#!/usr/bin/env node
/* make_synthetic_xzz.js — iRepairLab BV test fixture generator.
 *
 * Writes a small XZZ .pcb file with known contents so the browser pipeline can
 * be regression-tested without shipping a proprietary board file. It follows
 * the layout that raw_parser.js / part_data_parser.js / obdata_parser.js read:
 *
 *   0x00  "XZZPCB V1.0" header, byte 0x10 = 0 (plain) or XOR key
 *   0x28  net block offset (relative to 0x20)
 *   0x40  main data block size; main blocks start at 0x44
 *   main blocks: 0x05 SEGMENT, 0x01 ARC, 0x02 VIA, 0x07 DATA (DES/ECB/PKCS7)
 *   net block: u32 size, then { u32 entrySize, u32 index, name } entries
 *
 * This is a SYNTHETIC fixture. It proves the import/render pipeline works; it
 * does not replace validation against a real board file.
 *
 * Usage: node make_synthetic_xzz.js <out.pcb> [--xor <keyByte>] [--documented]
 *
 * --documented writes the record layout seen in real files, as documented in
 * boardripper/src/frontend/src/parsers/xzz-parser.ts: header word 0x20 = 0x20,
 * the refdes label first in a part, body outline on layer 17, three pad records
 * per pin, and the text sections after the "v6v6555v6v6" marker. Both the main
 * app and the legacy parsers read it. The default layout is a shortened one that
 * only the legacy parsers accept.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const CryptoJS = require(path.join(__dirname, "../boardviewer/scripts/node_modules/crypto-js"));

const MASTER_KEY = "DCFC12AC00000000";
const DOCUMENTED = process.argv.includes("--documented");

class W {
  constructor() { this.parts = []; }
  u8(v) { const b = Buffer.alloc(1); b.writeUInt8(v); this.parts.push(b); return this; }
  u16(v) { const b = Buffer.alloc(2); b.writeUInt16LE(v); this.parts.push(b); return this; }
  u32(v) { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); this.parts.push(b); return this; }
  i32(v) { const b = Buffer.alloc(4); b.writeInt32LE(v); this.parts.push(b); return this; }
  bytes(buf) { this.parts.push(Buffer.from(buf)); return this; }
  str(s) { const b = Buffer.from(s, "utf8"); this.u32(b.length); this.parts.push(b); return this; }
  get buf() { return Buffer.concat(this.parts); }
}

// Wrap a body as a main block: type byte, u32 size, body.
const block = (type, body) => new W().u8(type).u32(body.length).bytes(body).buf;

function segment(layer, x1, y1, x2, y2, width, net) {
  return block(0x05, new W().u32(layer).i32(x1).i32(y1).i32(x2).i32(y2).i32(width).u32(net).buf);
}
function arc(layer, cx, cy, r, a0, a1, width) {
  return block(0x01, new W().u32(layer).u32(cx).u32(cy).i32(r).i32(a0).i32(a1).i32(width).i32(0).buf);
}
function via(x, y, ro, ri, la, lb, net) {
  return block(0x02, new W().i32(x).i32(y).i32(ro).i32(ri).u32(la).u32(lb).u32(net).str("").buf);
}

// Part payload (decrypted form), then DES-encrypt it into a 0x07 DATA block.
function part({ ref, pkg, x, y, outline, pins, value }) {
  const sub = new W();
  if (DOCUMENTED) return documentedPart({ ref, pkg, x, y, outline, pins, value });
  for (const [x1, y1, x2, y2] of outline) {
    sub.u8(0x05).u32(28).bytes(new W().u32(28).u32(x1).u32(y1).u32(x2).u32(y2).u32(10000).u32(0).buf);
  }
  // Reference designator label (sub_type_06).
  const label = new W().u32(17).u32(x).u32(y).u32(0).u32(0).u32(0).u8(1).u8(0).str(ref).buf;
  sub.u8(0x06).u32(label.length).bytes(label);
  for (const p of pins) {
    const body = new W().u32(0).u32(p.x).u32(p.y).u32(0).u32(0).str(p.name)
      .u32(p.h).u32(p.w)
      .u8(0x00).u32(p.net).str(p.diode || "")
      .u32(0) // trailing un4
      .buf;
    sub.u8(0x09).u32(body.length).bytes(body);
  }
  const head = new W().u32(0).u32(0).u32(x).u32(y).u32(0).u8(1).u8(0).str(pkg).buf;
  return encryptPart(head, sub);
}

function documentedPart({ ref, pkg, x, y, outline, pins, value }) {
  const sub = new W();
  const label = (text) => {
    const b = new W().u32(17).u32(x).u32(y).u32(0).u32(0).u32(0).u8(1).u8(0).str(text).buf;
    sub.u8(0x06).u32(b.length).bytes(b);
  };
  label(ref);
  if (value) label(value);
  for (const [x1, y1, x2, y2] of outline) sub.u8(0x05).u32(28).bytes(new W().u32(17).u32(x1).u32(y1).u32(x2).u32(y2).u32(10000).u32(0).buf);
  for (const p of pins) {
    const body = new W().u32(0).u32(p.x).u32(p.y).u32(0).u32(0).str(p.name);
    for (let i = 0; i < 3; i++) body.u32(p.w).u32(p.h).u8(p.round ? 0x01 : 0x02);
    body.u32(0).u8(0).u32(p.net).u32(0).u32(0);
    sub.u8(0x09).u32(body.buf.length).bytes(body.buf);
  }
  return encryptPart(new W().u32(0).u32(0).u32(x).u32(y).u32(0).u8(1).u8(0).str(pkg).buf, sub);
}

function encryptPart(head, sub) {
  const payload = Buffer.concat([head, sub.buf]);
  payload.writeUInt32LE(payload.length - 4, 0); // part_size excludes itself
  const key = CryptoJS.enc.Hex.parse(MASTER_KEY);
  const enc = CryptoJS.DES.encrypt(CryptoJS.lib.WordArray.create(payload), key, {
    mode: CryptoJS.mode.ECB, padding: CryptoJS.pad.Pkcs7,
  });
  const ct = Buffer.from(enc.ciphertext.toString(CryptoJS.enc.Hex), "hex");
  return block(0x07, ct);
}

// --- Board content (raw units: 1/10000 mil; 1 mm ~= 393,701 units) --------
const MM = 393701;
const W_ = 30 * MM, H_ = 15 * MM;
const NETS = { 1: "GND", 2: "PP_VDD_MAIN", 3: "I2C0_SDA", ...(DOCUMENTED ? { 4: "PP_BATT_VCC", 5: "NC" } : {}) };

const main = [
  // Board outline (layer 28) plus a rounded corner arc.
  segment(28, 0, 0, W_, 0, 8000, 0),
  segment(28, W_, 0, W_, H_, 8000, 0),
  segment(28, W_, H_, 0, H_, 8000, 0),
  segment(28, 0, H_, 0, 0, 8000, 0),
  arc(28, 2 * MM, 2 * MM, 1 * MM, 0, 900000, 8000),
  // Top copper (layer 1) and bottom copper (layer 16).
  segment(1, 5 * MM, 7 * MM, 12 * MM, 7 * MM, 60000, 2),
  segment(1, 12 * MM, 7 * MM, 18 * MM, 10 * MM, 60000, 2),
  segment(16, 5 * MM, 4 * MM, 25 * MM, 4 * MM, 40000, 1),
  via(12 * MM, 7 * MM, 0.3 * MM | 0, 0.15 * MM | 0, 1, 16, 2),
  part({
    ref: "U1", pkg: "QFN4", x: 20 * MM, y: 9 * MM,
    outline: [[18 * MM, 7 * MM, 22 * MM, 7 * MM], [22 * MM, 7 * MM, 22 * MM, 11 * MM],
      [22 * MM, 11 * MM, 18 * MM, 11 * MM], [18 * MM, 11 * MM, 18 * MM, 7 * MM]],
    pins: [
      { name: "1", x: 19 * MM, y: 10 * MM, w: 0.6 * MM | 0, h: 0.6 * MM | 0, net: 2, diode: "0.412" },
      { name: "2", x: 21 * MM, y: 10 * MM, w: 0.6 * MM | 0, h: 0.6 * MM | 0, net: 3 },
      { name: "3", x: 21 * MM, y: 8 * MM, w: 0.6 * MM | 0, h: 0.6 * MM | 0, net: 1 },
      { name: "4", x: 19 * MM, y: 8 * MM, w: 0.6 * MM | 0, h: 0.6 * MM | 0, net: 1 },
    ],
  }),
  part({
    ref: "R1", pkg: "0201", x: 5 * MM, y: 6 * MM,
    outline: [[4 * MM, 5 * MM, 6 * MM, 5 * MM], [6 * MM, 5 * MM, 6 * MM, 7 * MM]],
    pins: [
      { name: "1", x: 5 * MM, y: 7 * MM, w: 0.4 * MM | 0, h: 0.4 * MM | 0, net: 2 },
      { name: "2", x: 5 * MM, y: 5 * MM, w: 0.4 * MM | 0, h: 0.4 * MM | 0, net: 1 },
    ],
  }),
];
if (DOCUMENTED) {
  // Two-pin parts so a net path exists: PP_VDD_MAIN - L1 - PP_BATT_VCC - J1.
  const two = (ref, value, cx, cy, n1, n2) => part({
    ref, value, pkg: "0402", x: cx * MM, y: cy * MM,
    outline: [[(cx - 1) * MM, (cy - 0.5) * MM, (cx + 1) * MM, (cy - 0.5) * MM], [(cx - 1) * MM, (cy + 0.5) * MM, (cx + 1) * MM, (cy + 0.5) * MM]],
    pins: [{ name: "1", x: (cx - 0.5) * MM, y: cy * MM, w: 0.4 * MM | 0, h: 0.4 * MM | 0, net: n1 },
      { name: "2", x: (cx + 0.5) * MM, y: cy * MM, w: 0.4 * MM | 0, h: 0.4 * MM | 0, net: n2 }],
  });
  main.push(two("C1", "10uF", 10, 10, 2, 1), two("L1", "1uH", 12, 4, 2, 4), two("J1", null, 26, 12, 4, 1), two("R2", "10K", 26, 5, 3, 5));
}
const mainBuf = Buffer.concat(main);

const netEntries = Object.entries(NETS).map(([i, n]) => {
  const name = Buffer.from(n, "utf8");
  return new W().u32(8 + name.length).u32(Number(i)).bytes(name).buf;
});
const netBody = Buffer.concat(netEntries);
const netBlock = new W().u32(netBody.length).bytes(netBody).buf;

const header = Buffer.alloc(0x44);
header.write("XZZPCB V1.0", 0, "ascii");
const netAbs = 0x44 + mainBuf.length;
header.writeUInt32LE(DOCUMENTED ? 0x20 : 0, 0x20);
header.writeUInt32LE(0, 0x24);
header.writeUInt32LE(netAbs - 0x20, 0x28);
header.writeUInt32LE(mainBuf.length, 0x40);
let file = Buffer.concat([header, mainBuf, netBlock]);

const args = process.argv.slice(2);
const out = args[0];
if (!out) { console.error("usage: make_synthetic_xzz.js <out.pcb> [--xor <keyByte>]"); process.exit(2); }
const xi = args.indexOf("--xor");
if (xi >= 0) {
  const key = Number(args[xi + 1]) & 0xff;
  if (!key) throw new Error("XOR key must be non-zero");
  file = Buffer.from(file.map((b) => b ^ key));
}
if (DOCUMENTED) {
  // Text sections after the marker are never XORed.
  file = Buffer.concat([file, Buffer.from("v6v6555v6v6\n===阻值\nPP_VDD_MAIN=0.412\n===电压\nPP_VDD_MAIN=3.8\n===信号\nPP_VDD_MAIN=main supply\n", "utf8")]);
}
fs.writeFileSync(out, file);
console.log(`wrote ${out} (${file.length} bytes${xi >= 0 ? ", XOR" : ""})`);
