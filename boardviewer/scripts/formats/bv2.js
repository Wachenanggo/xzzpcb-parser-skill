/* formats/bv2.js
 * BV2 text boardview: "#Layout#", "#Nail#" and "#Pin#" CSV sections with a
 * header row each. Section and column layout follow TRACE Boardviewer's bv2.ts
 * and bv-model.ts (MIT), which adapt OpenBoardView (MIT). Coordinates are inches.
 *
 * Coverage note: written from the documented layout; not yet checked against a
 * real BV2 export. Malformed files raise an error rather than guessing.
 */
"use strict";

const { buildBoard } = require("./model.js");

const INCH = 25.4;
const SECTIONS = ["Layout", "Nail", "Pin"];
const HEADERS = {
  Layout: ["x", "y", "r"],
  Nail: ["nail", "x", "y", "type", "grid", "tb", "net", "netname"],
  Pin: ["part", "tb", "pin", "name", "x", "y", "layer", "netname"],
};
const COLUMNS = {
  Layout: ["X", "Y", "R", "Group"],
  Nail: ["Nail", "X", "Y", "Type", "Grid", "TB", "NET", "NetName"],
  Pin: ["Part", "TB", "Pin", "Name", "X", "Y", "Layer", "Net"],
};
const NUMERIC = {
  Layout: ["X", "Y", "R", "Group"],
  Nail: ["X", "Y"],
  Pin: ["Pin", "X", "Y", "Layer"],
};

/** Minimal RFC-4180 style CSV line splitter: commas, optional double-quoted fields. */
function csvFields(line) {
  const out = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  if (quoted) throw new Error("BV2: unterminated quote in CSV record.");
  out.push(cur);
  return out;
}

const num = (s, what) => {
  const t = (s || "").trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) throw new Error(`BV2: invalid ${what} "${String(s).slice(0, 40)}".`);
  return Number(t);
};

const isMilAnnotation = (v) => /^\d+(?:\.\d+)?MIL$/i.test(v || "");

function parse(bytes) {
  let off = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) off = 3;
  const text = Buffer.from(bytes.buffer, bytes.byteOffset + off, bytes.byteLength - off).toString("utf8");
  if (!/^[ \t\r\n]*#Layout#(?:\r\n|\r|\n|$)/.test(text)) return null;

  const tables = { Layout: [], Nail: [], Pin: [] };
  const hasGroup = { value: false };
  const seen = new Set();
  let current = null, expecting = false, width = 0;

  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/\s+$/, "");
    if (!line) continue;
    const marker = /^#([^#]+)#$/.exec(line);
    if (marker && !line.includes(",")) {
      if (expecting) throw new Error("BV2: a section is missing its column header.");
      if (!SECTIONS.includes(marker[1])) throw new Error(`BV2: unknown section ${marker[1]}.`);
      if (seen.has(marker[1])) throw new Error("BV2: duplicate section.");
      seen.add(marker[1]);
      current = marker[1]; expecting = true; width = 0;
      continue;
    }
    if (!current) throw new Error("BV2: a record occurs before the first section.");
    const fields = csvFields(line);
    if (expecting) {
      const actual = fields.map((f) => f.trim().toLowerCase());
      const expected = [...HEADERS[current]];
      if (current === "Layout" && actual.length === 4 && actual[3] === "group") { expected.push("group"); hasGroup.value = true; }
      if (actual.length !== expected.length || actual.some((f, i) => f !== expected[i])) throw new Error("BV2: unsupported CSV column header.");
      width = actual.length; expecting = false;
      continue;
    }
    if (fields.length !== width) throw new Error("BV2: wrong field count in a record.");
    const row = {};
    fields.forEach((f, i) => {
      const key = COLUMNS[current][i];
      row[key] = NUMERIC[current].includes(key) ? num(f, `${current} ${key}`) : f;
    });
    tables[current].push(row);
  }
  if (expecting) throw new Error("BV2: a section is missing its column header.");
  if (seen.size !== SECTIONS.length) throw new Error("BV2: Layout, Nail and Pin sections are all required.");

  // Outline: one polygon from the Layout rows (TRACE: one group, else reject).
  const outline = tables.Layout.map((r) => ({ x: r.X, y: r.Y })); // inches; buildBoard applies INCH

  const parts = [], pins = [], refParts = new Map(), warnings = [];
  let generated = 0, unconnected = 0;
  const side = (v) => {
    if (v === "(T)") return "top";
    if (v === "(B)") return "bottom";
    throw new Error("BV2: unsupported side marker; expected (T) or (B).");
  };
  for (const r of tables.Pin) {
    const ref = (r.Part || "").trim();
    if (!ref) throw new Error("BV2: invalid component reference.");
    const pinSide = side(r.TB);
    const label = (r.Name || "").trim();
    if (!label) generated++;
    let part = refParts.get(ref);
    if (!part) { part = { key: `component:${parts.length}`, ref, side: pinSide }; refParts.set(ref, part); parts.push(part); }
    else if (part.side !== pinSide) part.side = "both";
    let net = (r.Net || "").trim();
    if (/^UNCONNECTED\d*$/i.test(net)) { unconnected++; net = ""; }
    const number = label || String(r.Pin);
    pins.push({ part: part.key, number, name: number, side: pinSide, x: r.X, y: r.Y, net, ...(label ? {} : { numberGenerated: true }) });
  }
  for (const r of tables.Nail) {
    const id = (r.Nail || "").trim();
    const probe = /^\$\d+$/.test(id) ? id.slice(1) : id;
    const nailSide = side(r.TB);
    let net = (r.NetName || "").trim();
    if (/^UNCONNECTED\d*$/i.test(net)) { unconnected++; net = ""; }
    const key = `testpoint:${parts.length}`;
    parts.push({ key, ref: `TP:${probe}`, side: nailSide, position: { x: r.X, y: r.Y } });
    pins.push({ part: key, number: probe, name: probe, x: r.X, y: r.Y, side: nailSide, net });
  }
  if (hasGroup.value && new Set(tables.Layout.map((r) => r.Group)).size > 1) throw new Error("BV2: multiple Layout groups have no validated contour interpretation.");
  if (generated) warnings.push(`${generated} pins have no source name; their source ordinals are shown instead.`);
  if (unconnected) warnings.push(`${unconnected} exporter UNCONNECTED placeholders are shown without a net.`);

  return buildBoard({ format: "BV2 text boardview", unitsToMm: INCH, parts, pins, outlines: outline.length >= 3 ? [outline] : [], warnings });
}

module.exports = { id: "bv2", name: "BV2 text boardview", parse };
