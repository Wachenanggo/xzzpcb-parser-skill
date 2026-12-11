/* formats/brd.js
 * Landrex / TestLink BRD (plain or byte-rotated "encoded") and TOPTEST BRD2
 * text boardviews. Layouts follow OpenBoardView's BRDFile.cpp / BRD2File.cpp
 * (MIT, Copyright (c) 2016 Chloridite and OpenBoardView contributors); the
 * adapter structure follows TRACE Boardviewer's brd.ts (MIT).
 * Coordinates are in mil (0.0254 mm per unit).
 *
 * Coverage note: written from the documented layouts; not yet checked against
 * a real vendor BRD export. Malformed files raise an error rather than guessing.
 */
"use strict";

const { buildBoard } = require("./model.js");

const MIL = 0.0254;
const ENCODED_HEADER = [0x23, 0xe2, 0x63, 0x28];
const MAX_ROWS = 1000000;
const UNCONNECTED = /^UNCONNECTED\d*$/i;

const fail = (fmt, msg) => { throw new Error(`${fmt}: ${msg}`); };
const num = (tok, what) => {
  const v = tok !== undefined && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(tok) ? Number(tok) : NaN;
  if (!Number.isFinite(v)) throw new Error(`BRD: invalid ${what}${tok === undefined ? "" : ` "${String(tok).slice(0, 40)}"`}.`);
  return v;
};
const int = (tok, what, max = MAX_ROWS) => {
  const v = num(tok, what);
  if (!Number.isSafeInteger(v) || v < 0 || v > max) throw new Error(`BRD: invalid ${what}.`);
  return v;
};
const netOf = (name) => (!name || UNCONNECTED.test(name) ? "" : name);
const decodeText = (bytes) => {
  let off = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) off = 3;
  return Buffer.from(bytes.buffer, bytes.byteOffset + off, bytes.byteLength - off).toString("utf8");
};

/** Only the byte signature decides "encoded": every byte except CR, LF and NUL is rotated and inverted (BRDFile.cpp:43-50). */
function decodeRotated(bytes) {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    out[i] = b === 0 || b === 10 || b === 13 ? b : ~((b >>> 6) | (b << 2)) & 0xff;
  }
  return out;
}

const isEncoded = (bytes) => bytes.length >= 4 && ENCODED_HEADER.every((b, i) => bytes[i] === b);

/** Returns the parsed Board-shaped object, or null when the bytes are not a BRD/BRD2 text file. */
function parse(bytes) {
  if (bytes.length > 64 * 1024 * 1024) throw new Error("BRD: file exceeds the 64 MiB import limit.");
  const encoded = isEncoded(bytes);
  const text = decodeText(encoded ? decodeRotated(bytes) : bytes).replace(/\0[\0\t\r\n ]*$/, "");
  if (!encoded && /^[ \t]*BRDOUT:/m.test(text)) return parseBrd2(text);
  if (!encoded && !(/^[ \t]*str_length:[ \t]*$/m.test(text) && /^[ \t]*var_data:[ \t]*$/m.test(text))) return null;
  if (encoded && !/^[ \t]*(str_length|var_data):/m.test(text) && !/^[ \t]*BRDOUT:/m.test(text)) throw new Error("BRD: the decoded content is not valid text.");
  return parseLandrex(text);
}

function parseLandrex(text) {
  const sections = new Map();
  let section = "";
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(str_length|var_data|Format|format|Parts|Pins1|Pins|Pins2|Nails):$/.exec(line);
    if (m) {
      section = m[1] === "format" ? "Format" : m[1] === "Pins1" ? "Parts" : m[1] === "Pins2" ? "Pins" : m[1];
      if (sections.has(section)) fail("BRD", `duplicate ${section} section.`);
      sections.set(section, []);
      continue;
    }
    const rows = sections.get(section);
    if (rows) rows.push(line);
  }
  const header = sections.get("var_data");
  if (!header || header.length !== 1) fail("BRD", "missing or invalid record counts.");
  const counts = header[0].split(/\s+/);
  if (counts.length !== 4 && counts.length !== 6) fail("BRD", "record counts need four fields, optionally followed by two numeric header values.");
  const [outlineCount, partCount, pinCount, nailCount] = counts.slice(0, 4).map((v) => int(v, "record count"));

  const outline = (sections.get("Format") || []).map((line) => {
    const f = line.split(/\s+/);
    if (f.length !== 2) fail("BRD", "outline point needs two coordinates.");
    return { x: num(f[0]), y: num(f[1]) };
  });

  const ends = [];
  const parts = (sections.get("Parts") || []).map((line, i) => {
    const f = line.split(/\s+/);
    if (f.length < 3) fail("BRD", "component needs name, type and pin boundary.");
    const code = int(f.at(-2), "component type", 255);
    const end = int(f.at(-1), "pin boundary", pinCount);
    if (end < (ends.at(-1) || 0)) fail("BRD", "decreasing component pin boundary.");
    ends.push(end);
    // BRDFile.cpp:109-110: type 1 and 4-7 are top, 2 and 8+ are bottom; 0 and 3 keep "both".
    const side = code === 1 || (code >= 4 && code < 8) ? "top" : code === 2 || code >= 8 ? "bottom" : "both";
    return { key: `part:${i}`, ref: f.slice(0, -2).join(" "), side };
  });

  const nailNets = new Map();
  const nails = (sections.get("Nails") || []).map((line) => {
    const f = line.split(/\s+/);
    if (f.length < 4) fail("BRD", "test point needs probe, coordinates, side and an optional net.");
    const probe = String(int(f[0], "probe"));
    const net = netOf(f.slice(4).join(" "));
    nailNets.set(probe, net);
    return { probe, x: num(f[1]), y: num(f[2]), side: int(f[3], "test point side") === 1 ? "top" : "bottom", net };
  });

  const partCounter = new Map();
  const pins = (sections.get("Pins") || []).map((line, index) => {
    const f = line.split(/\s+/);
    if (f.length < 4) fail("BRD", "pin needs coordinates, probe and component.");
    const parent = int(f[3], "pin component", parts.length);
    if (!parent) fail("BRD", "pin component is one-based.");
    const part = parts[parent - 1];
    const ordinal = (partCounter.get(part.key) || 0) + 1;
    partCounter.set(part.key, ordinal);
    const probe = num(f[2]);
    if (!Number.isInteger(probe)) fail("BRD", "probe must be an integer.");
    // BRDFile.cpp:145-152: a pin without its own net takes the net of the test point with the same probe.
    const net = f[4] ? netOf(f.slice(4).join(" ")) : nailNets.get(String(probe)) || "";
    return { part: part.key, number: String(ordinal), name: String(ordinal), net, side: part.side, x: num(f[0]), y: num(f[1]) };
  });

  if (outline.length !== outlineCount || parts.length !== partCount || pins.length !== pinCount || nails.length !== nailCount)
    fail("BRD", "a record count does not match its header.");

  const owners = new Set(pins.map((p) => p.part));
  const drawable = parts.filter((p) => owners.has(p.key));
  const warnings = [];
  if (drawable.length !== parts.length) warnings.push(`${parts.length - drawable.length} components without pins were omitted (the file gives them no position).`);

  // Test points become one-pin TP:<probe> components, as in the BVR and XZZ paths.
  nails.forEach((n, i) => {
    const key = `nail:${i}`;
    drawable.push({ key, ref: `TP:${n.probe}`, side: n.side, position: { x: n.x, y: n.y } });
    pins.push({ part: key, number: n.probe, name: n.probe, net: n.net, side: n.side, x: n.x, y: n.y });
  });

  return buildBoard({ format: "Landrex/TestLink BRD", unitsToMm: MIL, parts: drawable, pins, outlines: outline.length >= 3 ? [outline] : [], warnings });
}

function parseBrd2(text) {
  const rows = new Map(), counts = new Map();
  let section = "", width = 0, height = 0;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(BRDOUT|NETS|PARTS|PINS|NAILS):\s*(.*)$/.exec(line);
    if (m) {
      section = m[1];
      if (rows.has(section)) fail("BRD2", `duplicate ${section} section.`);
      const f = m[2].split(/\s+/).filter(Boolean);
      if (f.length !== (section === "BRDOUT" ? 3 : 1)) fail("BRD2", `invalid ${section} header.`);
      counts.set(section, int(f[0], "record count"));
      if (section === "BRDOUT") { width = num(f[1]); height = num(f[2]); }
      rows.set(section, []);
      continue;
    }
    const list = rows.get(section);
    if (list) list.push(line);
  }
  for (const r of ["BRDOUT", "NETS", "PARTS", "PINS"]) if (!rows.has(r)) fail("BRD2", `missing ${r} section.`);
  for (const [name, list] of rows) if (list.length !== counts.get(name)) fail("BRD2", `${name} count does not match its header.`);

  const outline = rows.get("BRDOUT").map((line) => {
    const f = line.split(/\s+/);
    if (f.length !== 2) fail("BRD2", "invalid outline point.");
    const p = { x: num(f[0]), y: num(f[1]) };
    if (p.x > width || p.y > height) fail("BRD2", "outline point lies outside the declared board size.");
    return p;
  });

  const nets = new Map();
  for (const line of rows.get("NETS")) {
    const f = line.split(/\s+/);
    const id = int(f[0], "net id", Number.MAX_SAFE_INTEGER);
    if (nets.has(id)) fail("BRD2", "duplicate net id.");
    nets.set(id, f.slice(1).join(" "));
  }
  const netOf2 = (tok) => netOf(nets.get(int(tok, "net id", Number.MAX_SAFE_INTEGER)));

  const sideCode = (tok) => {
    const c = int(tok, "side code", 2);
    return c === 1 ? "top" : c === 2 ? "bottom" : "both";
  };

  const pinRows = rows.get("PINS");
  const starts = [];
  const parts = rows.get("PARTS").map((line, i) => {
    const f = line.split(/\s+/);
    if (f.length !== 7) fail("BRD2", "component needs seven fields.");
    const side = sideCode(f[6]);
    let y1 = num(f[2]), y2 = num(f[4]);
    if (side === "bottom") { y1 = height - y1; y2 = height - y2; } // BRD2File.cpp:190-193
    const start = int(f[5], "component pin start", pinRows.length);
    if (i === 0 ? start !== 0 : start < starts[i - 1]) fail("BRD2", "component pin ranges must start at 0 and never decrease.");
    starts.push(start);
    return { key: `part:${i}`, ref: f[0], side, position: { x: (num(f[1]) + num(f[3])) / 2, y: (y1 + y2) / 2 } };
  });

  const pins = [];
  parts.forEach((part, i) => {
    const end = starts[i + 1] !== undefined ? starts[i + 1] : pinRows.length;
    let sameSide = false;
    for (let p = starts[i]; p < end; p++) {
      const f = pinRows[p].split(/\s+/);
      if (f.length !== 4) fail("BRD2", "pin needs four fields.");
      const side = sideCode(f[3]);
      const y = num(f[1]);
      sameSide = sameSide || (side !== "both" && side === part.side);
      // BRD2File.cpp:203: every pin that is not on top is mirrored by the board height.
      pins.push({ part: part.key, number: String(p - starts[i] + 1), name: String(p - starts[i] + 1), side, x: num(f[0]), y: side === "top" ? y : height - y, net: netOf2(f[2]) });
    }
    // BRD2File.cpp:204-215: pins on no own-side component means through-hole, visible from both sides.
    if (end > starts[i] && !sameSide) part.side = "both";
  });
  if (pins.length !== pinRows.length) fail("BRD2", "unassigned pins.");

  (rows.get("NAILS") || []).forEach((line, i) => {
    const f = line.split(/\s+/);
    if (f.length !== 5) fail("BRD2", "test point needs five fields.");
    const side = int(f[4], "test point side") === 1 ? "top" : "bottom";
    const y = num(f[2]);
    const probe = String(int(f[0], "probe"));
    const key = `nail:${i}`;
    parts.push({ key, ref: `TP:${probe}`, side, position: { x: num(f[1]), y: side === "top" ? y : height - y } });
    pins.push({ part: key, number: probe, name: probe, net: netOf2(f[3]), side, x: num(f[1]), y: side === "top" ? y : height - y });
  });

  return buildBoard({ format: "TOPTEST BRD2", unitsToMm: MIL, parts, pins, outlines: outline.length >= 3 ? [outline] : [], warnings: [] });
}

module.exports = { id: "brd", name: "Landrex/TestLink BRD", parse };
