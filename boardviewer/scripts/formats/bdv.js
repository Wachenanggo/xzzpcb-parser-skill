/* formats/bdv.js
 * Honhan BDV: the format.asc / pins.asc / nails.asc trio behind "<<name>>"
 * markers, plain or encoded. Section markers, header lengths and the encoding
 * follow OpenBoardView's BDVFile.cpp (MIT, Copyright (c) 2016 Chloridite and
 * OpenBoardView contributors); the structure follows TRACE Boardviewer's bdv.ts
 * (MIT). Coordinates are inches.
 *
 * Coverage note: written from the documented layout; not yet checked against a
 * real BDV export. Malformed files raise an error rather than guessing.
 */
"use strict";

const { buildBoard } = require("./model.js");

const INCH = 25.4;
const FORMAT = "<<format.asc>>", PINS = "<<pins.asc>>", NAILS = "<<nails.asc>>";
const HEADERS = new Map([[FORMAT, 8], [PINS, 8], [NAILS, 7]]);
const ENCODED_MARKER = "dd:1.3?,r?-=bb";
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const MARKER = /^<<[^<>]{1,64}>>$/;

const fail = (msg) => { throw new Error(`BDV: ${msg}`); };
const dec = (tok, what) => {
  const v = tok !== undefined && DECIMAL.test(tok) ? Number(tok) : NaN;
  if (!Number.isFinite(v)) fail(`invalid ${what}${tok === undefined ? "" : ` "${String(tok).slice(0, 40)}"`}.`);
  return v;
};
const int = (tok, what, signed = false) => {
  const v = tok !== undefined && /^[+-]?\d{1,15}$/.test(tok) ? Number(tok) : NaN;
  if (!Number.isSafeInteger(v) || (!signed && v < 0)) fail(`invalid ${what}.`);
  return v;
};
const unconnected = (n) => /^UNCONNECTED\d*$/i.test(n || "");

/** BDVFile.cpp decode_bdv: every byte except CR, LF and NUL becomes (key - byte) mod 256; key starts at 0xA0. */
function decodeBdv(data) {
  const out = new Uint8Array(data.length);
  let key = 0xa0;
  for (let i = 0; i < data.length; i++) {
    const b = data[i];
    if (b === 13 && data[i + 1] === 10) key++;
    out[i] = b === 13 || b === 10 || b === 0 ? b : (key - b) & 0xff;
    if (key > 285) key = 159;
  }
  return out;
}

const indexOfAscii = (data, needle) => Buffer.from(data.buffer, data.byteOffset, data.byteLength).indexOf(needle, 0, "latin1");

function splitSections(text) {
  const sections = new Map();
  let current;
  const lines = text.split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (MARKER.test(t)) {
      const header = HEADERS.get(t);
      current = undefined;
      if (header === undefined) continue; // unknown sections are ignored, as the reference does
      if (sections.has(t)) fail(`duplicate ${t} section.`);
      // Skip the fixed header lines after the marker.
      i += header;
      current = [];
      sections.set(t, current);
      continue;
    }
    if (!t) continue;
    if (current) current.push({ no: i + 1, text: t });
  }
  return sections;
}

function parseFormat(rows) {
  return rows.map(({ no, text }) => {
    const f = text.split(/\s+/);
    if (f.length !== 2 && f.length !== 3) fail(`line ${no}: an outline point needs two coordinates and optionally a radius.`);
    return { x: dec(f[0], "outline X"), y: dec(f[1], "outline Y") };
  });
}

function parsePins(rows) {
  const parts = [];
  for (const { no, text } of rows) {
    if (/^Part\s/i.test(text)) {
      const f = text.split(/\s+/);
      if (f.length < 3) fail(`line ${no}: a Part line needs a reference and a side marker.`);
      const marker = f.at(-1);
      parts.push({ ref: f.slice(1, -1).join(" "), side: marker === "(T)" ? "top" : "bottom", pins: [] });
      continue;
    }
    const part = parts.at(-1);
    if (!part) fail(`line ${no}: a pin record appears before the first Part line.`);
    // `id name X Y layer net [probes]`; the name may hold blanks, so fixed fields are taken from the front after the id.
    const f = text.split(/\s+/);
    if (f.length < 6) fail(`line ${no}: a pin needs id, name, X, Y, layer and net.`);
    int(f[0], "pin id");
    const probeLast = /^[@*]?\d+(?:,[@*]?\d+)*(?:,)?$/.test(f.at(-1)) && f.length >= 8;
    const tail = probeLast ? f.length - 1 : f.length;
    // Find the X Y layer tuple nearest the end, then the net is the rest of the line up to the probe column.
    let c = -1;
    for (let k = tail - 1; k >= 2; k--) {
      if (DECIMAL.test(f[k - 2]) && DECIMAL.test(f[k - 1]) && /^[+-]?\d+$/.test(f[k])) { c = k - 2; break; }
    }
    if (c < 0) fail(`line ${no}: pin coordinates not found.`);
    const name = f.slice(1, c).join(" ");
    const x = dec(f[c], "pin X"), y = dec(f[c + 1], "pin Y");
    int(f[c + 2], "pin layer", true);
    let net = f.slice(c + 3, tail).join(" ");
    if (unconnected(net)) net = "";
    part.pins.push({ number: name, name, net, side: part.side, x, y });
  }
  return parts;
}

function parseNails(rows) {
  return rows.map(({ no, text }) => {
    const f = text.split(/\s+/);
    const probe = /^(?:[^\d\s]|[^\dA-Za-z\s]{2,3})(\d+)$/.exec(f[0]);
    if (!probe) fail(`line ${no}: invalid probe marker or probe id.`);
    if (f.length < 8) fail(`line ${no}: a test point needs probe, X, Y, type, grid, side, net id and net.`);
    const side = f[5] === "(T)" ? "top" : "bottom";
    let net = f[7];
    if (unconnected(net)) net = "";
    return { probe: String(int(probe[1], "probe")), x: dec(f[1], "test point X"), y: dec(f[2], "test point Y"), side, net };
  });
}

function parse(bytes) {
  let text;
  const bomUtf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  if (bomUtf16) {
    // UTF-16LE with a BOM; big-endian (FE FF) is byte-swapped first.
    let raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes[0] === 0xfe) { raw = Buffer.from(raw); raw.swap16(); }
    text = raw.toString("utf16le");
  } else {
    const encoded = indexOfAscii(bytes, ENCODED_MARKER) >= 0;
    const source = encoded ? decodeBdv(bytes) : bytes;
    text = Buffer.from(source.buffer, source.byteOffset, source.byteLength).toString("latin1");
  }
  // Not a BDV unless the pins section marker is present (the format marker alone is not enough).
  if (!text.includes(PINS)) return null;
  const sections = splitSections(text);
  const formatRows = sections.get(FORMAT), pinRows = sections.get(PINS);
  if (!pinRows) fail(`missing ${PINS} section.`);
  const outline = formatRows ? parseFormat(formatRows) : [];
  const parts = parsePins(pinRows);
  const nails = parseNails(sections.get(NAILS) || []);

  const warnings = [];
  const drawable = [];
  const pins = [];
  let emptyParts = 0;
  for (const p of parts) {
    if (!p.pins.length) { emptyParts++; continue; }
    const key = `part:${drawable.length}`;
    drawable.push({ key, ref: p.ref, side: p.side });
    for (const pin of p.pins) pins.push({ ...pin, part: key });
  }
  if (emptyParts) warnings.push(`${emptyParts} components without pins were omitted (the file gives them no position).`);
  nails.forEach((n, i) => {
    const key = `nail:${i}`;
    drawable.push({ key, ref: `TP:${n.probe}`, side: n.side, position: { x: n.x, y: n.y } });
    pins.push({ part: key, number: n.probe, name: n.probe, net: n.net, side: n.side, x: n.x, y: n.y });
  });
  if (!drawable.length) fail("no component with pins was found.");

  return buildBoard({ format: "Honhan BDV", unitsToMm: INCH, parts: drawable, pins, outlines: outline.length >= 3 ? [outline] : [], warnings });
}

module.exports = { id: "bdv", name: "Honhan BDV", parse };
