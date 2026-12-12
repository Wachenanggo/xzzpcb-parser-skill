/* formats/cst.js
 * CAST binary boardview. Layout follows OpenBoardView CSTFile.cpp (MIT,
 * Copyright (c) 2016 Chloridite and OpenBoardView contributors) and TRACE
 * Boardviewer's cst.ts (MIT): little-endian i16 counts and byte-prefixed
 * strings; "CDev" component section, net names, then a "CPad" section of
 * 16-byte pin records. Coordinates are mil (int16). The format has no body
 * geometry or outline: components are placed by their test pads.
 *
 * Coverage note: tested on synthetic files, not yet on a real CST export.
 */
"use strict";

const { buildBoard } = require("./model.js");

const dec = (b) => {
  let s;
  try { s = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { s = new TextDecoder("windows-1252").decode(b); }
  return s.replace(/\0+$/, "");
};

function parse(data) {
  if (!(data.length >= 12 && data[6] === 4 && data[7] === 0 && Buffer.from(data.subarray(8, 12)).toString("latin1") === "CDev")) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 0;
  const fail = (m) => { throw new Error(`CST: ${m}`); };
  const need = (n) => { if (!Number.isInteger(n) || n < 0 || o + n > data.length) fail("truncated binary record."); };
  const skip = (n) => { need(n); o += n; };
  const u8 = () => { need(1); return data[o++]; };
  const i16 = () => { need(2); const v = view.getInt16(o, true); o += 2; return v; };
  const count = () => { const v = i16(); if (v < 0) fail("negative record count."); return v; };
  const str = (n) => { need(n); const v = dec(data.subarray(o, o + n)); o += n; return v; };

  const partCount = count();
  skip(4);
  if (str(count()) !== "CDev") fail("missing CDev section.");
  if (!partCount) fail("no component records.");
  const parts = [], pins = [];
  for (let i = 0; i < partCount; i++) {
    const ref = str(u8());
    if (!ref) fail("empty component name.");
    skip(4);
    const layer = u8();
    if ([0x04, 0x08, 0x09, 0x0a].includes(layer)) fail(`component layer code 0x${layer.toString(16).padStart(2, "0")} occurs in real exports but its top/bottom mapping is not validated.`);
    if (layer !== 0x0c && layer !== 0x01) fail(`unsupported component layer code 0x${layer.toString(16).padStart(2, "0")} for ${ref}.`);
    parts.push({ key: String(i), ref, side: layer === 0x0c ? "top" : "bottom" });
    skip(6);
  }
  o -= 2; // the last two bytes of the final CDev record hold the net count
  const netCount = count(), nets = [];
  for (let i = 0; i < netCount; i++) nets.push(str(u8()));
  let cpad = -1;
  for (let i = o; i + 4 <= data.length; i++) if (data[i] === 67 && data[i + 1] === 80 && data[i + 2] === 97 && data[i + 3] === 100) { cpad = i; break; }
  if (cpad < 8 || view.getUint16(cpad - 2, true) !== 4) fail("missing CPad section.");
  o = cpad - 8;
  const pinCount = count();
  skip(10);
  need(pinCount * 16);
  let orphan;
  for (let i = 0; i < pinCount; i++) {
    const partId = i16(); i16();
    const netId = i16(), x = i16(), y = i16();
    i16(); skip(4);
    if (netId < 0 || netId >= nets.length) fail("pin references an invalid net.");
    if (partId >= partCount) fail(`pin ${i + 1} references component ${partId} but only ${partCount} are declared.`);
    if (partId < 0 && !orphan) { orphan = { key: "orphan", ref: "ICT", side: "both" }; parts.push(orphan); }
    const parent = partId < 0 ? orphan : parts[partId];
    pins.push({ part: parent.key, number: String(i + 1), name: String(i + 1), net: nets[netId], side: parent.side, x, y });
  }
  const used = new Set(pins.map((p) => p.part));
  const drawable = parts.filter((p) => used.has(p.key)), omitted = parts.length - drawable.length;
  const warnings = omitted ? [`CST: ${omitted} components own no test pad and have no geometry in this format; they are omitted.`] : [];
  return buildBoard({ format: "CST", parts: drawable, pins, unitsToMm: 0.0254, warnings });
}

module.exports = { id: "cst", name: "CST boardview", parse };
