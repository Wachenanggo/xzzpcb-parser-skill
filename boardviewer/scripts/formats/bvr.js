/* formats/bvr.js
 * BVR raw boardview reader (BVRAW_FORMAT_1 and BVRAW_FORMAT_3), the common
 * OpenBoardView / FlexBV boardview format. Clean-room from the documented
 * section and record layouts (OpenBoardView BVRFile.cpp / BVR3File.cpp, MIT),
 * emitting the skill's normalized model.
 *
 * BVRAW_FORMAT_1: inch units; <<Layout>>, <<Pin>>, <<Nail>> sections, each after
 *   one unused header line.
 * BVRAW_FORMAT_3: mil units; PART_* / PIN_* keyword records with pad radii.
 *
 * Coverage note: validated on synthetic fixtures (well-formed files), not yet on
 * real vendor exports. Malformed files raise an error rather than guessing.
 */
"use strict";

const { buildBoard } = require("./model.js");

const INCH = 25.4; // BVR1 coordinates are inches
const MIL = 0.0254; // BVR3 coordinates are mil
const PART_SIDES = { T: "top", B: "bottom", O: "both" };

function decodeText(bytes) {
  let off = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) off = 3;
  return Buffer.from(bytes.buffer, bytes.byteOffset + off, bytes.byteLength - off).toString("utf8");
}
const num = (tok, label) => {
  const v = tok !== undefined && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(tok) ? Number(tok) : NaN;
  if (!Number.isFinite(v)) throw new Error(`BVR: invalid ${label}${tok === undefined ? "" : ` "${String(tok).slice(0, 40)}"`}.`);
  return v;
};
const netOf = (name) => (!name || /^UNCONNECTED\d*$/i.test(name) ? "" : name);
const side1 = (tok) => (tok === "(T)" ? "top" : "bottom");

function version(text) {
  const m = text.match(/(?:^|[\r\n])\s*BVRAW_FORMAT_(\d{1,9})\b/);
  return m ? Number(m[1]) : undefined;
}

/* ---------------- BVRAW_FORMAT_1 ---------------- */
function parseBvr1(text) {
  const lines = text.split(/\r\n|\r|\n/);
  const sections = { "<<Layout>>": [], "<<Pin>>": [], "<<Nail>>": [] };
  let current = null, skip = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^<<[^<>]{1,64}>>$/.test(line)) {
      current = sections[line] !== undefined ? line : null;
      skip = current ? 1 : 0; // one unused header line follows each marker
      continue;
    }
    if (!line) continue;
    if (current && skip > 0) { skip--; continue; }
    if (current) sections[current].push(raw);
  }

  const outline = sections["<<Layout>>"].map((row) => {
    const f = row.trim().split(/\s*,\s*|\s+/);
    return { x: num(f[0], "outline X"), y: num(f[1], "outline Y") };
  });

  const parts = [];
  const pins = [];
  let last = null;
  for (const row of sections["<<Pin>>"]) {
    const f = row.trim().split(/\s+/);
    if (f.length < 8 || f.length > 9) throw new Error("BVR1: a pin needs part, side, id, name, X, Y, layer, net (and optional probe).");
    const side = side1(f[1]);
    if (!last || last.ref !== f[0]) { last = { key: "part" + parts.length, ref: f[0], side, position: undefined }; parts.push(last); }
    pins.push({ part: last.key, number: f[3], name: f[3], net: netOf(f[7]), side, x: num(f[4], "pin X"), y: num(f[5], "pin Y") });
  }

  // Nails: tag<TAB>X Y type grid side netId net [probe] -> one-pin TP component.
  sections["<<Nail>>"].forEach((row, i) => {
    const tab = row.indexOf("\t");
    const rest = (tab < 0 ? row : row.slice(tab + 1)).trim().split(/\s+/);
    if (rest.length < 7) throw new Error("BVR1: a test point needs X, Y, type, grid, side, net id and net.");
    const key = "tp" + i;
    const side = side1(rest[4]);
    parts.push({ key, ref: "TP:" + (i + 1), side });
    pins.push({ part: key, number: "1", name: "1", net: netOf(rest[6]), side, x: num(rest[0], "test point X"), y: num(rest[1], "test point Y") });
  });

  return buildBoard({ format: "BVR raw boardview (BVRAW_FORMAT_1)", unitsToMm: INCH, parts, pins, outlines: outline.length >= 3 ? [outline] : [], warnings: [] });
}

/* ---------------- BVRAW_FORMAT_3 ---------------- */
function parseBvr3(text) {
  const lines = text.split(/\r\n|\r|\n/);
  const parts = [];
  const pins = [];
  const loops = [];
  let part = null, pin = null;

  const finish = () => {
    if (!part) return;
    if (!part.origin) throw new Error(`BVR3: part ${part.ref} has no PART_ORIGIN.`);
    const key = "part" + parts.length;
    parts.push({ key, ref: part.ref, side: part.side || "both", position: part.origin });
    part.pins.forEach((p, ord) => {
      const given = p.number || p.name;
      const number = given || "~" + (ord + 1);
      pins.push({
        part: key, number, name: p.name || number, net: netOf(p.net || ""),
        side: p.side || part.side || "both",
        x: part.origin.x + p.origin.x, y: part.origin.y + p.origin.y,
        ...(p.radius !== undefined ? { radius: p.radius } : {}),
        ...(given ? {} : { numberGenerated: true }),
      });
    });
    part = null;
  };

  for (const raw of lines) {
    const row = raw.trim();
    if (!row) continue;
    const sp = row.search(/\s/);
    const kw = sp < 0 ? row : row.slice(0, sp);
    const rest = sp < 0 ? "" : row.slice(sp).trim();
    const args = rest ? rest.split(/\s+/) : [];
    const pair = (label) => ({ x: num(args[0], label + " X"), y: num(args[1], label + " Y") });
    switch (kw) {
      case "PART_NAME": if (part) finish(); part = { ref: rest, side: null, origin: null, pins: [] }; break;
      case "PART_SIDE": part.side = PART_SIDES[rest] || "both"; break;
      case "PART_ORIGIN": part.origin = pair("part origin"); break;
      case "PIN_NUMBER": (pin = pin || {}).number = rest; break;
      case "PIN_NAME": (pin = pin || {}).name = rest; break;
      case "PIN_SIDE": (pin = pin || {}).side = PART_SIDES[rest] || "both"; break;
      case "PIN_NET": (pin = pin || {}).net = rest; break;
      case "PIN_ORIGIN": (pin = pin || {}).origin = pair("pin origin"); break;
      case "PIN_RADIUS": (pin = pin || {}).radius = num(args[0], "pin radius"); break;
      case "PIN_END": if (pin && pin.origin) { part.pins.push(pin); } pin = null; break;
      case "PART_END": finish(); break;
      case "OUTLINE_POINTS": {
        const loop = [];
        for (let k = 0; k + 1 < args.length; k += 2) loop.push({ x: num(args[k], "outline X"), y: num(args[k + 1], "outline Y") });
        if (loop.length >= 3) loops.push(loop);
        break;
      }
      default: break; // ignore unknown keywords
    }
  }
  if (part) finish();
  if (!parts.length) throw new Error("BVR3: no PART_NAME ... PART_END block was found.");
  return buildBoard({ format: "BVR raw boardview (BVRAW_FORMAT_3)", unitsToMm: MIL, parts, pins, outlines: loops, warnings: [] });
}

function parse(bytes) {
  const text = decodeText(bytes);
  const v = version(text);
  if (v === undefined) throw new Error("BVR: no BVRAW_FORMAT_<n> line found.");
  if (v !== 1 && v !== 3) throw new Error(`BVR: BVRAW_FORMAT_${v} is not supported; only 1 and 3 are documented.`);
  return v === 1 ? parseBvr1(text) : parseBvr3(text);
}

module.exports = { id: "bvr", name: "BVR raw boardview", parse };
