/* formats/altium.js
 * Altium Designer PcbDoc: the native binary OLE compound file and the ASCII
 * export (|RECORD=... lines). Record layouts come from public documentation only
 * (KiCad developer docs "Altium import formats", the Altium ECAD object
 * reference); structure follows TRACE Boardviewer's altium.ts (MIT).
 *
 * Binary streams read: /Components6/Data, /Nets6/Data, /Pads6/Data (+ /Header
 * counts) and optional /Board6/Data outline vertices. NOT read: tracks, vias,
 * arcs, fills, regions, polygons, text, models, rules. Net membership therefore
 * covers component pads only; free pads are skipped. Coordinates: binary int32
 * in 1/10000 mil (2.54e-6 mm); text values need a mil/mm/in suffix.
 *
 * Coverage note: tested on synthetic files only, not yet on a real Altium design.
 */
"use strict";

const { buildBoard } = require("./model.js");
const { MAGIC, readCompound } = require("./cfb.js");

const MIL_MM = 0.0254, UNIT_MM = MIL_MM / 10000, ABSENT = 0xffff, PAD_MIN = 110;
const latin1 = new TextDecoder("windows-1252");
const fail = (m) => { throw new Error(m); };

/** |KEY=VALUE| property text; only wanted keys are kept. */
class Props {
  constructor(text, keep) {
    this.v = new Map(); this.c = new Set();
    for (const field of text.split("|")) {
      const eq = field.indexOf("=");
      if (eq <= 0) continue;
      const key = field.slice(0, eq).trim().toUpperCase();
      const bare = key.startsWith("%UTF8%") ? key.slice(6) : key;
      if (!keep(bare)) continue;
      const value = field.slice(eq + 1), prior = this.v.get(key);
      if (prior === undefined) this.v.set(key, value); else if (prior !== value) this.c.add(key);
    }
  }
  has(k) { return this.v.has(k); }
  keys() { return [...this.v.keys()]; }
  get(k) {
    if (this.v.has("%UTF8%" + k)) fail(`Altium field ${k} is stored as %UTF8% text, which is not decoded.`);
    if (this.c.has(k)) fail(`Altium field ${k} appears twice with different values.`);
    return this.v.get(k);
  }
}
const COMPONENT_KEYS = new Set(["SOURCEDESIGNATOR", "PATTERN", "LAYER", "X", "Y", "ROTATION"]);
const NET_KEYS = new Set(["NAME"]);
const BOARD_KEY = /^(?:KIND|(?:VX|VY|KIND|CX|CY|R|SA|EA)\d+)$/;
const PAD_KEYS = new Set(["NAME", "COMPONENT", "NET", "LAYER", "X", "Y", "XSIZE", "YSIZE", "SHAPE", "ROTATION", "HOLESIZE"]);

function coordMm(value, label) {
  if (value === undefined || !String(value).trim()) fail(`Altium ${label} is missing.`);
  const m = /^([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(mil|mm|in)?$/i.exec(String(value).trim());
  if (!m) fail(`Invalid Altium ${label}: ${String(value).slice(0, 40)}.`);
  const mag = Number(m[1]), unit = m[2] && m[2].toLowerCase();
  if (!unit) { if (mag !== 0) fail(`Altium ${label} "${value}" has no unit suffix (mil, mm or in).`); return 0; }
  return mag * (unit === "mil" ? MIL_MM : unit === "mm" ? 1 : 25.4);
}
const degrees = (v) => { if (v === undefined || !String(v).trim()) return 0; const n = Number(v); if (!Number.isFinite(n)) fail("Invalid Altium rotation."); return ((n % 360) + 360) % 360; };

/** Where an object sits for a top/bottom view: a side, "inner" copper, or "other" (no copper). */
function textLayer(value, label, pad) {
  const l = (value || "").trim().toUpperCase();
  if (!l) fail(`Altium ${label} has no LAYER.`);
  if (l === "TOP") return "top";
  if (l === "BOTTOM") return "bottom";
  if (/^MID\d+$/.test(l)) return "inner";
  if (pad && l === "MULTILAYER") return "both";
  if (pad && /^(?:MECHANICAL\d+|TOPOVERLAY|BOTTOMOVERLAY|TOPPASTE|BOTTOMPASTE|TOPSOLDER|BOTTOMSOLDER|DRILLGUIDE|KEEPOUT|DRILLDRAWING)$/.test(l)) return "other";
  return fail(`Altium ${label} is on layer "${l.slice(0, 40)}", which cannot be shown in a top/bottom view.`);
}
function idLayer(layer, label) {
  if (layer === 1) return "top";
  if (layer === 32) return "bottom";
  if (layer === 74) return "both";
  if ((layer >= 2 && layer <= 31) || (layer >= 39 && layer <= 54)) return "inner";
  if ((layer >= 33 && layer <= 38) || (layer >= 55 && layer <= 73)) return "other";
  return fail(`Altium ${label} is on layer id ${layer}, which is not a documented pad layer.`);
}
function padShape(code, w, h, label) {
  const square = Math.abs(w - h) < 1e-9;
  if (code === 1) return { approx: !square };
  if (code === 2 || code === 3 || code === 9) return { approx: code !== 2 };
  return fail(`Altium ${label} has pad shape code ${code === undefined ? "(missing)" : code}, which is not documented.`);
}
const ASCII_SHAPES = { 1: 1, ROUND: 1, 2: 2, RECTANGLE: 2, RECTANGULAR: 2, 3: 3, OCTAGONAL: 3, 9: 9, ROUNDEDRECTANGLE: 9 };
function padSize(w, h, hole, label) {
  if (w < 0 || h < 0 || (w === 0) !== (h === 0)) fail(`Altium ${label} has non-positive dimensions.`);
  if (w > 0) return { w, h, holeOnly: false };
  const d = hole();
  return d > 0 ? { w: d, h: d, holeOnly: true } : undefined;
}

function outlineFromProps(props, stats) {
  const v = [];
  for (let i = 0; props.has(`VX${i}`) || props.has(`VY${i}`); i++) {
    if (i >= 20000) fail("Altium board outline exceeds the vertex limit.");
    v.push({ x: coordMm(props.get(`VX${i}`), `outline VX${i}`), y: coordMm(props.get(`VY${i}`), `outline VY${i}`) });
    const kind = (props.get(`KIND${i}`) || "0").trim();
    if (!/^\d+$/.test(kind)) fail(`Altium outline KIND${i} is not a number.`);
    if (kind !== "0") stats.arcs++;
  }
  if (props.keys().filter((k) => /^V[XY]\d+$/.test(k)).length !== v.length * 2) fail("Altium board outline vertex numbers are not contiguous from 0.");
  if (v.length >= 2 && Math.hypot(v[0].x - v.at(-1).x, v[0].y - v.at(-1).y) < 1e-6) v.pop();
  return v.length >= 3 ? v : [];
}

function componentPart(index, props, stats) {
  const ref = (props.get("SOURCEDESIGNATOR") || "").trim();
  const label = `component ${ref || index + 1}`, use = textLayer(props.get("LAYER"), label, false);
  const position = { x: coordMm(props.get("X"), `${label} X`), y: coordMm(props.get("Y"), `${label} Y`) };
  degrees(props.get("ROTATION"));
  if (use === "inner") { stats.innerComponents++; return undefined; }
  if (!ref) stats.unnamed++;
  return { key: String(index), ref: ref || `#${index + 1}`, side: use, position };
}

const newStats = () => ({ approximated: 0, free: 0, unnamed: 0, arcs: 0, innerComponents: 0, innerComponentPads: 0, innerPads: 0, nonCopperPads: 0, holeOnlyPads: 0, sizelessPads: 0, emptyPads: 0 });

function assemble(format, parts, pins, outline, stats) {
  const w = ["Altium import reads components, pads, nets and the board outline only; tracks, vias, copper pours, cutouts, text and component bodies are not imported."];
  if (stats.unnamed) w.push(`${stats.unnamed} components carry no designator; placeholder references (#n) are shown.`);
  if (stats.free) w.push(`${stats.free} free pads that belong to no component were not imported.`);
  if (stats.innerComponents) w.push(`${stats.innerComponents} components sit on an inner layer and were not imported with their ${stats.innerComponentPads} pads.`);
  if (stats.innerPads) w.push(`${stats.innerPads} pads on inner copper layers were not imported.`);
  if (stats.nonCopperPads) w.push(`${stats.nonCopperPads} pads on layers without copper were not imported.`);
  if (stats.holeOnlyPads) w.push(`${stats.holeOnlyPads} pads have no copper size, only a hole; the hole is drawn as a round pad.`);
  if (stats.sizelessPads) w.push(`${stats.sizelessPads} pads have neither a copper size nor a hole and were not imported.`);
  if (stats.emptyPads) w.push(`${stats.emptyPads} pads have an empty designator; placeholder pin numbers (#n) are shown.`);
  if (stats.arcs) w.push(`${stats.arcs} board-outline arcs are drawn as straight chords.`);
  if (stats.approximated) w.push(`${stats.approximated} pads with rounded or special shapes are shown as simple approximations.`);
  return buildBoard({ format, unitsToMm: 1, parts, pins, outlines: outline.length ? [outline] : [], warnings: w });
}
function padNumbers(pins) {
  const ord = new Map();
  for (const p of pins) { const n = (ord.get(p.part) || 0) + 1; ord.set(p.part, n); if (!p.number) { p.number = `#${n}`; p.name = p.number; } }
}

/* ------------------------- ASCII variant ------------------------- */
function asciiIndex(value, limit, label) {
  if (value === undefined || value.trim() === "" || value.trim() === "-1") return undefined;
  if (!/^\d+$/.test(value.trim()) || Number(value) >= limit) fail(`Altium pad ${label} index ${value.slice(0, 20)} is out of range (${limit} records).`);
  return Number(value);
}
function parseAscii(text) {
  const format = "Altium ASCII PcbDoc", records = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    if (!records.length && /^\s*\|HEADER=/i.test(line)) { if (/schematic/i.test(line)) fail("This is an Altium schematic document (SchDoc), not a board."); return; }
    const m = /^\s*\|?RECORD=([^|]*)/i.exec(line);
    if (!m && records.length && records.at(-1).kind === "TEXT") return;
    if (!m) fail(`Altium ASCII line ${index + 1} is not a |RECORD= record.`);
    records.push({ kind: m[1].trim().toUpperCase(), line, at: index + 1 });
  });
  if (records.length && /^\d+$/.test(records[0].kind)) fail("This is an Altium schematic document (SchDoc), not a board.");
  const boards = records.filter((r) => r.kind === "BOARD");
  if (boards.length !== 1) fail(boards.length ? "Altium ASCII file has more than one Board record." : "Altium ASCII file has no |RECORD=Board record.");
  const board = new Props(boards[0].line, (k) => BOARD_KEY.test(k) || k === "RECORD");
  const kind = board.get("KIND") || "";
  if (kind.toLowerCase() !== "protel_advanced_pcb") fail(`Altium ASCII Board record has KIND=${kind.slice(0, 40) || "(missing)"}; only Protel_Advanced_PCB is understood.`);
  const stats = newStats(), nets = [], names = new Set(), parts = [], pins = [], comps = [], padLines = [];
  for (const r of records) {
    if (r.kind === "NET") {
      const name = new Props(r.line, (k) => NET_KEYS.has(k)).get("NAME");
      if (!name) fail(`Altium Net record on line ${r.at} has no NAME.`);
      if (names.has(name)) fail(`Altium net name "${name.slice(0, 40)}" is declared twice.`);
      names.add(name); nets.push(name);
    } else if (r.kind === "COMPONENT") comps.push(new Props(r.line, (k) => COMPONENT_KEYS.has(k)));
    else if (r.kind === "PAD") padLines.push(r);
  }
  const placed = comps.map((p, i) => componentPart(i, p, stats));
  for (const p of placed) if (p) parts.push(p);
  for (const { line, at } of padLines) {
    const p = new Props(line, (k) => PAD_KEYS.has(k));
    const component = asciiIndex(p.get("COMPONENT"), placed.length, "COMPONENT"), net = asciiIndex(p.get("NET"), nets.length, "NET");
    if (component === undefined) { stats.free++; continue; }
    if (!placed[component]) { stats.innerComponentPads++; continue; }
    const name = (p.get("NAME") || "").trim(), label = `pad ${placed[component].ref}.${name || `(line ${at})`}`;
    const missing = ["X", "Y", "XSIZE", "YSIZE", "LAYER"].filter((k) => !p.has(k));
    if (missing.length) fail(`Altium ASCII ${label} lacks ${missing.join(", ")}; this pad record layout is not understood.`);
    const use = textLayer(p.get("LAYER"), label, true);
    if (use === "inner") { stats.innerPads++; continue; }
    if (use === "other") { stats.nonCopperPads++; continue; }
    const size = padSize(coordMm(p.get("XSIZE"), `${label} XSIZE`), coordMm(p.get("YSIZE"), `${label} YSIZE`), () => (p.has("HOLESIZE") ? coordMm(p.get("HOLESIZE"), `${label} HOLESIZE`) : 0), label);
    if (!size) { stats.sizelessPads++; continue; }
    const shape = padShape(ASCII_SHAPES[(p.get("SHAPE") || "").trim().toUpperCase()], size.w, size.h, label);
    if (size.holeOnly) stats.holeOnlyPads++; else if (shape.approx) stats.approximated++;
    if (net !== undefined && !nets[net]) fail(`Altium ${label} references net ${net}, which has no name.`);
    if (!name) stats.emptyPads++;
    pins.push({ part: String(component), number: name, name, net: net === undefined ? "" : nets[net], side: use, x: coordMm(p.get("X"), `${label} X`), y: coordMm(p.get("Y"), `${label} Y`), radius: Math.min(size.w, size.h) / 2 });
  }
  padNumbers(pins);
  return assemble(format, parts, pins, outlineFromProps(board, stats), stats);
}

/* ------------------------- binary variant ------------------------- */
class Reader {
  constructor(data, label) { this.data = data; this.label = label; this.o = 0; }
  get left() { return this.data.length - this.o; }
  bad(reason) { return fail(`Altium ${this.label} stream is ${reason} at byte ${this.o}.`); }
  u8() { if (this.left < 1) this.bad("truncated"); return this.data[this.o++]; }
  block(max = 1 << 20) {
    if (this.left < 4) this.bad("truncated");
    const w = new DataView(this.data.buffer, this.data.byteOffset + this.o, 4).getUint32(0, true);
    if (w >>> 24) this.bad(`using a block size word with flag byte 0x${(w >>> 24).toString(16)}`);
    this.o += 4;
    if (w > this.left) this.bad(`truncated (block of ${w} bytes declared, ${this.left} left)`);
    if (w > max) this.bad(`using a block of ${w} bytes, over the ${max} byte limit`);
    const v = this.data.subarray(this.o, this.o + w); this.o += w; return v;
  }
  pascal() {
    const b = this.block(256);
    if (!b.length) return "";
    if (b[0] + 1 > b.length) this.bad("malformed (Pascal string longer than its block)");
    return latin1.decode(b.subarray(1, 1 + b[0]));
  }
  props(keep, max) {
    const b = this.block(max), end = b.indexOf(0);
    return new Props(latin1.decode(b.subarray(0, end < 0 ? b.length : end)), keep);
  }
}
function propRecords(data, label, keep) {
  const r = new Reader(data, label), out = [];
  while (r.left > 0) { if (out.length >= 0xfffe) fail(`Altium ${label} record count exceeds the 65534 records a pad can reference.`); out.push(r.props(keep)); }
  return out;
}
function checkHeader(header, count, label) {
  if (!header) return;
  if (header.length < 4) fail(`Altium ${label}/Header stream is truncated.`);
  const declared = new DataView(header.buffer, header.byteOffset, 4).getUint32(0, true);
  if (declared !== count) fail(`Altium ${label}/Header declares ${declared} records but ${count} were found.`);
}

function parseBinary(data) {
  const format = "Altium binary PcbDoc", c = readCompound(data);
  const stamp = latin1.decode((c.stream("/FileHeader") || new Uint8Array()).subarray(0, 512).filter((b) => b !== 0));
  if (/Schematic Capture/i.test(stamp)) fail("This is an Altium schematic document (SchDoc), not a board.");
  if (/Schematic Library/i.test(stamp)) fail("Altium schematic symbol library (SchLib) detected; it has no board placement.");
  if (/Binary Library File/i.test(stamp) || c.stream("/Library/Data")) fail("Altium PCB footprint library (PcbLib) detected; it has no board placement.");
  const found = c.paths.slice(0, 12).join(", ");
  const required = ["Nets6/Data", "Components6/Data", "Pads6/Data"], missing = required.filter((p) => !c.stream(`/${p}`));
  if (missing.length === required.length) fail(`OLE compound file is not an Altium PCB document (entries: ${found || "none"}).`);
  if (missing.length) fail(`Altium binary PcbDoc is missing the ${missing.join(" and ")} stream(s) (entries: ${found}).`);
  const stats = newStats();
  const netRecords = propRecords(c.stream("/Nets6/Data"), "Nets6", (k) => NET_KEYS.has(k));
  checkHeader(c.stream("/Nets6/Header"), netRecords.length, "Nets6");
  const names = new Set();
  const nets = netRecords.map((r, i) => {
    const name = r.get("NAME");
    if (name === undefined) fail(`Altium Nets6 record ${i} has no NAME.`);
    if (name && names.has(name)) fail(`Altium net name "${name.slice(0, 40)}" is declared twice (Nets6 record ${i}).`);
    names.add(name); return name;
  });
  const compRecords = propRecords(c.stream("/Components6/Data"), "Components6", (k) => COMPONENT_KEYS.has(k));
  checkHeader(c.stream("/Components6/Header"), compRecords.length, "Components6");
  const placed = compRecords.map((r, i) => componentPart(i, r, stats)), parts = placed.filter(Boolean);

  const pins = [], reader = new Reader(c.stream("/Pads6/Data"), "Pads6");
  let padCount = 0;
  while (reader.left > 0) {
    padCount++;
    const type = reader.u8();
    if (type !== 2) reader.bad(`holding record type ${type}; only pad records (type 2) are understood`);
    const designator = reader.pascal().trim();
    reader.block(); reader.block(); reader.block();
    const main = reader.block();
    reader.block();
    if (main.length < PAD_MIN) fail(`Altium pad "${designator}" main record is ${main.length} bytes; the documented layout needs ${PAD_MIN}.`);
    const f = new DataView(main.buffer, main.byteOffset, main.byteLength);
    const layer = f.getUint8(0), netIndex = f.getUint16(3, true), compIndex = f.getUint16(7, true);
    if (netIndex !== ABSENT && netIndex >= nets.length) fail(`Altium pad "${designator}" references net ${netIndex} of ${nets.length}.`);
    if (compIndex === ABSENT) { stats.free++; continue; }
    if (compIndex >= placed.length) fail(`Altium pad "${designator}" references component ${compIndex} of ${placed.length}.`);
    if (!placed[compIndex]) { stats.innerComponentPads++; continue; }
    const label = `pad ${placed[compIndex].ref}.${designator || `#${padCount}`}`, use = idLayer(layer, label);
    if (use === "inner") { stats.innerPads++; continue; }
    if (use === "other") { stats.nonCopperPads++; continue; }
    const mode = f.getUint8(62);
    if (mode > 2) fail(`Altium ${label} has pad mode ${mode}, which is not documented.`);
    const useBottom = layer === 32 && mode !== 0;
    const size = padSize((useBottom ? f.getInt32(37, true) : f.getInt32(21, true)) * UNIT_MM, (useBottom ? f.getInt32(41, true) : f.getInt32(25, true)) * UNIT_MM, () => Math.max(0, f.getInt32(45, true)) * UNIT_MM, label);
    if (!size) { stats.sizelessPads++; continue; }
    const shape = padShape(f.getUint8(useBottom ? 51 : 49), size.w, size.h, label);
    if (size.holeOnly) stats.holeOnlyPads++; else if (shape.approx) stats.approximated++;
    if (netIndex !== ABSENT && !nets[netIndex]) fail(`Altium ${label} references net ${netIndex}, which has no name.`);
    if (!designator) stats.emptyPads++;
    pins.push({ part: String(compIndex), number: designator, name: designator, net: netIndex === ABSENT ? "" : nets[netIndex], side: use, x: f.getInt32(13, true) * UNIT_MM, y: f.getInt32(17, true) * UNIT_MM, radius: Math.min(size.w, size.h) / 2 });
  }
  checkHeader(c.stream("/Pads6/Header"), padCount, "Pads6");
  padNumbers(pins);
  const bd = c.stream("/Board6/Data");
  const outline = bd && bd.length ? outlineFromProps(new Reader(bd, "Board6").props((k) => BOARD_KEY.test(k), 16 << 20), stats) : [];
  return assemble(format, parts, pins, outline, stats);
}

function looksAscii(data) {
  const slice = data.subarray(0, 256);
  const head = slice[0] === 0xff && slice[1] === 0xfe ? Buffer.from(slice).toString("utf16le") : Buffer.from(slice).toString("latin1");
  return /^(?:﻿|\xEF\xBB\xBF)?\s*\|(?:RECORD|HEADER)=/i.test(head);
}

function parse(bytes) {
  const isCfb = MAGIC.every((b, i) => bytes[i] === b);
  if (isCfb) return parseBinary(bytes);
  if (!looksAscii(bytes)) return null;
  const text = bytes[0] === 0xff && bytes[1] === 0xfe ? Buffer.from(bytes.subarray(2)).toString("utf16le") : Buffer.from(bytes).toString("utf8").replace(/^﻿/, "");
  return parseAscii(text);
}

module.exports = { id: "altium", name: "Altium PcbDoc", parse, looksAscii };
