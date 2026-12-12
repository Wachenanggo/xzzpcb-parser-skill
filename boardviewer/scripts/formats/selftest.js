#!/usr/bin/env node
/* formats/selftest.js — fast checks for the format layer (no external files).
 * Run: node formats/selftest.js   (from the scripts/ folder)
 * Covers: byte detection of every known format, and BVR1/BVR3 parsing into the
 * normalized model. XZZ needs crypto-js + a real .pcb, so it is exercised
 * separately by parse_board.js, not here.
 */
"use strict";

const assert = require("assert");
const { detect } = require("./detect.js");
const bvr = require("./bvr.js");

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log("ok - " + name); };
const bytes = (s) => new Uint8Array(Buffer.from(s, "binary"));

ok("detect XZZ", () => assert.equal(detect(bytes("XZZPCB V1.0\0")).id, "xzz"));
ok("detect BVR", () => assert.equal(detect(bytes("BVRAW_FORMAT_1\n")).id, "bvr"));
ok("detect BV2", () => { const d = detect(bytes("#Layout#\r\n")); assert.equal(d.id, "bv2"); assert.equal(d.supported, true); });
ok("detect KiCad", () => { const d = detect(bytes("(kicad_pcb (version 1))")); assert.equal(d.id, "kicad"); assert.equal(d.supported, true); });
ok("detect Altium compound", () => assert.equal(detect(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 1, 1, 1])).id, "altium"));
ok("detect none for junk", () => assert.equal(detect(bytes("not a board file")), null));

const bvr1 = [
  "BVRAW_FORMAT_1", "<<Layout>>", "X,Y", "0,0", "1,0", "1,0.5", "0,0.5",
  "<<Pin>>", "hdr", "U1 (T) 1 1 0.1 0.1 1 VCC", "U1 (T) 2 2 0.2 0.1 1 GND", "R1 (B) 1 1 0.5 0.2 1 VCC",
  "<<Nail>>", "hdr", "n1\t0.3 0.3 1 A1 (T) 5 TP_VCC", "",
].join("\n");
ok("parse BVR1", () => {
  const b = bvr.parse(bytes(bvr1));
  assert.equal(b.components.length, 3);
  assert.equal(b.pins.length, 4);
  const vcc = b.nets.find((n) => n.name === "VCC");
  assert.equal(vcc.pinIds.length, 2); // U1.1 and R1.1
  assert.equal(b.components[1].side, "bottom"); // R1 is (B)
  assert.ok(Math.abs(b.pins[0].x - 2.54) < 1e-6); // 0.1 inch -> 2.54 mm
  assert.equal(b.outline.length, 4);
});

const bvr3 = [
  "BVRAW_FORMAT_3", "OUTLINE_POINTS 0 0 100 0 100 50 0 50",
  "PART_NAME U1", "PART_SIDE T", "PART_ORIGIN 10 10",
  "PIN_NUMBER 1", "PIN_NAME A1", "PIN_NET VCC", "PIN_ORIGIN 1 1", "PIN_RADIUS 5", "PIN_END",
  "PIN_NUMBER 2", "PIN_NET GND", "PIN_ORIGIN 2 1", "PIN_END", "PART_END", "",
].join("\n");
ok("parse BVR3", () => {
  const b = bvr.parse(bytes(bvr3));
  assert.equal(b.components.length, 1);
  assert.equal(b.pins.length, 2);
  assert.ok(Math.abs(b.pins[0].x - 0.2794) < 1e-6); // (10+1) mil -> 0.2794 mm
  assert.ok(Math.abs(b.pins[0].radius - 0.127) < 1e-6); // 5 mil -> 0.127 mm
  assert.equal(b.nets.length, 2);
});


/* ---- BRD (Landrex plain, Landrex encoded, TOPTEST BRD2), BV2 CSV, BDV ---- */
const brd = require("./brd.js");
const bv2 = require("./bv2.js");
const bdv = require("./bdv.js");
const { ADAPTERS } = require("./registry.js");

// Inverse of brd.js decodeRotated, so the encoded path is tested on a real round trip.
const encodeRotated = (text) => {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const p = text.charCodeAt(i);
    if (p === 0 || p === 10 || p === 13) { out[i] = p; continue; }
    const r = (~p) & 0xff;
    out[i] = ((r >>> 2) | (r << 6)) & 0xff;
  }
  return out;
};

const landrex = [
  "str_length:", "var_data:", "4 1 2 1",
  "Format:", "0 0", "100 0", "100 50", "0 50",
  "Parts:", "U1 1 2",
  "Pins:", "10 10 1 1 VCC", "20 10 2 1 GND",
  "Nails:", "5 50 25 1 VCC", "",
].join("\n");
const brd2 = [
  "BRDOUT: 4 100 50", "0 0", "100 0", "100 50", "0 50",
  "NETS: 2", "1 VCC", "2 GND",
  "PARTS: 1", "U1 10 10 30 30 0 1",
  "PINS: 2", "15 15 1 1", "25 15 2 1",
  "NAILS: 0", "",
].join("\n");
const bv2Text = [
  "#Layout#", "X,Y,R", "0,0,0", "1,0,0", "1,1,0", "0,1,0",
  "#Nail#", "Nail,X,Y,Type,Grid,TB,NET,NetName", "$5,0.5,0.5,0,A1,(T),1,VCC",
  "#Pin#", "Part,TB,Pin,Name,X,Y,Layer,Netname", "U1,(T),1,A,0.2,0.2,1,VCC", "U1,(T),2,B,0.3,0.2,1,GND", "",
].join("\n");
const hdr = (n) => Array.from({ length: n }, (_, i) => "banner " + i);
const bdvText = [
  "<<format.asc>>", ...hdr(8), "0 0", "2 0", "2 1", "0 1",
  "<<pins.asc>>", ...hdr(8), "Part U1 (T)", "1 A 0.5 0.5 1 VCC", "2 B 0.6 0.5 1 GND",
  "<<nails.asc>>", ...hdr(7), "@5 0.2 0.2 0 A1 (T) 1 VCC", "",
].join("\n");

const shape = (b) => ({ comps: b.components.length, pins: b.pins.length, nets: b.nets.length, outline: b.outline.length });
const expectShape = (b, want) => assert.deepStrictEqual(shape(b), want);

ok("detect BRD (Landrex) supported", () => assert.equal(detect(bytes(landrex)).id, "brd"));
ok("detect BRD2 maps to brd adapter", () => assert.equal(detect(bytes(brd2)).id, "brd"));
ok("detect BV2 supported", () => assert.equal(detect(bytes(bv2Text)).supported, true));
ok("detect plain BDV supported", () => { const d = detect(bytes(bdvText)); assert.equal(d.id, "bdv"); assert.equal(d.supported, true); });
ok("registry exposes brd, bv2, bdv", () => { for (const k of ["brd", "bv2", "bdv"]) assert.ok(ADAPTERS[k]); });

ok("parse Landrex BRD (plain)", () => {
  const b = brd.parse(bytes(landrex));
  expectShape(b, { comps: 2, pins: 3, nets: 2, outline: 4 });
  assert.equal(b.nets.find((n) => n.name === "VCC").pinIds.length, 2); // pin 1 and test point 5
  assert.ok(Math.abs(b.pins[0].x - 0.254) < 1e-9); // 10 mil -> 0.254 mm
});

ok("parse Landrex BRD (encoded round trip)", () => {
  const enc = encodeRotated(landrex);
  assert.deepStrictEqual([...enc.subarray(0, 4)], [0x23, 0xe2, 0x63, 0x28]);
  expectShape(brd.parse(enc), { comps: 2, pins: 3, nets: 2, outline: 4 });
});

ok("parse TOPTEST BRD2", () => {
  const b = brd.parse(bytes(brd2));
  expectShape(b, { comps: 1, pins: 2, nets: 2, outline: 4 });
  assert.equal(b.pins[0].net, "VCC");
  assert.equal(b.components[0].side, "top");
});

ok("parse BV2 CSV", () => {
  const b = bv2.parse(bytes(bv2Text));
  expectShape(b, { comps: 2, pins: 3, nets: 2, outline: 4 });
  assert.equal(b.nets.find((n) => n.name === "VCC").pinIds.length, 2);
  assert.ok(Math.abs(b.pins[0].x - 5.08) < 1e-9); // 0.2 inch -> 5.08 mm
});

ok("parse plain BDV", () => {
  const b = bdv.parse(bytes(bdvText));
  expectShape(b, { comps: 2, pins: 3, nets: 2, outline: 4 });
  assert.ok(Math.abs(b.pins[0].x - 12.7) < 1e-9); // 0.5 inch -> 12.7 mm
  assert.equal(b.nets.find((n) => n.name === "GND").pinIds.length, 1);
});

ok("parse encoded BDV", () => {
  // Inverse of decodeBdv: decode gives plain = (key - enc) mod 256, so enc = (key - plain) mod 256.
  // The fixture uses LF line endings only, so the key never advances.
  const plain = Buffer.from(bdvText, "latin1");
  const out = new Uint8Array(plain.length);
  for (let i = 0; i < plain.length; i++) {
    const p = plain[i];
    out[i] = p === 13 || p === 10 || p === 0 ? p : (0xa0 - p) & 0xff;
  }
  const b = bdv.parse(out);
  expectShape(b, { comps: 2, pins: 3, nets: 2, outline: 4 });
});


/* ---- KiCad ---- */
const kicad = require("./kicad.js");
const kicadText = [
  '(kicad_pcb (version 20240108) (generator pcbnew)',
  '  (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (44 "Edge.Cuts" user))',
  '  (net 0 "") (net 1 "VCC") (net 2 "GND")',
  '  (footprint "R_0603" (layer "F.Cu") (at 10 20 90)',
  '    (property "Reference" "R1")',
  '    (pad "1" smd rect (at -1 0) (size 1 1) (layers "F.Cu" "F.Paste" "F.Mask") (net 1 "VCC"))',
  '    (pad "2" smd rect (at 1 0) (size 1 1) (layers "F.Cu") (net 2 "GND")))',
  '  (footprint "C_0603" (layer "B.Cu") (at 30 20)',
  '    (property "Reference" "C1")',
  '    (pad "1" smd rect (at 0 0) (size 1 1) (layers "B.Cu") (net 1 "VCC")))',
  '  (gr_line (start 0 0) (end 50 0) (layer "Edge.Cuts"))',
  '  (gr_line (start 50 0) (end 50 40) (layer "Edge.Cuts"))',
  '  (gr_line (start 50 40) (end 0 40) (layer "Edge.Cuts"))',
  '  (gr_line (start 0 40) (end 0 0) (layer "Edge.Cuts")))',
].join("\n");
ok("parse KiCad", () => {
  const b = kicad.parse(bytes(kicadText));
  expectShape(b, { comps: 2, pins: 3, nets: 2, outline: 4 });
  assert.equal(b.components[1].side, "bottom");
  assert.equal(b.nets.find((n) => n.name === "VCC").pinIds.length, 2);
  // R1 at (10,20) rotated 90 deg: local (-1,0) -> source (10,21), flipped Y -> -21.
  assert.ok(Math.abs(b.pins[0].x - 10) < 1e-9 && Math.abs(b.pins[0].y + 21) < 1e-9);
});
ok("parse KiCad 8+ pad net by name", () => {
  const b = kicad.parse(bytes(kicadText.split('(net 1 "VCC")').join('(net "VCC")').split('(net 2 "GND")').join('(net "GND")')));
  assert.equal(b.nets.find((n) => n.name === "VCC").pinIds.length, 2);
});


/* ---- EAGLE ---- */
const eagle = require("./eagle.js");
const eagleText = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<eagle version="9.6.2"><drawing><board>',
  '<plain>',
  '<wire x1="0" y1="0" x2="50" y2="0" width="0" layer="20"/>',
  '<wire x1="50" y1="0" x2="50" y2="40" width="0" layer="20"/>',
  '<wire x1="50" y1="40" x2="0" y2="40" width="0" layer="20"/>',
  '<wire x1="0" y1="40" x2="0" y2="0" width="0" layer="20"/>',
  '</plain>',
  '<libraries><library name="lib"><packages>',
  '<package name="R0603"><smd name="1" x="-1" y="0" dx="1" dy="1" layer="1"/><smd name="2" x="1" y="0" dx="1" dy="1" layer="1"/></package>',
  '</packages></library></libraries>',
  '<elements>',
  '<element name="R1" library="lib" package="R0603" value="10k" x="10" y="20"/>',
  '<element name="R2" library="lib" package="R0603" value="10k" x="30" y="20" rot="MR0"/>',
  '</elements>',
  '<signals>',
  '<signal name="VCC"><contactref element="R1" pad="1"/><contactref element="R2" pad="1"/></signal>',
  '<signal name="GND"><contactref element="R1" pad="2"/></signal>',
  '</signals>',
  '</board></drawing></eagle>',
].join("\n");
ok("parse EAGLE", () => {
  const b = eagle.parse(bytes(eagleText));
  expectShape(b, { comps: 2, pins: 4, nets: 2, outline: 4 });
  assert.equal(b.components[1].side, "bottom");
  assert.equal(b.nets.find((n) => n.name === "VCC").pinIds.length, 2);
  // R2 is mirrored: local pad 1 at (-1,0) lands at x = 30 + 1 = 31.
  assert.ok(Math.abs(b.pins[2].x - 31) < 1e-9);
  assert.equal(b.pins[2].side, "bottom");
});
ok("EAGLE rejects a library and a mismatched tag", () => {
  assert.throws(() => eagle.parse(bytes('<eagle><drawing><library name="x"/></drawing></eagle>')), /library/);
  assert.throws(() => eagle.parse(bytes('<eagle><drawing><board></drawing></eagle>')), /mismatched|malformed/);
});


/* ---- FZ / CAE and CST ---- */
const zlibMod = require("zlib");
const fz = require("./fz.js");
const cst = require("./cst.js");
const fzContent = [
  "UNIT:millimeters",
  "A!REFDES!COMP_INSERTION_CODE!SYM_NAME!SYM_MIRROR!SYM_ROTATE",
  "S!U1!0!QFN!NO!0", "S!C1!0!C0402!YES!0",
  "A!NET_NAME!REFDES!PIN_NUMBER!PIN_NAME!PIN_X!PIN_Y!TEST_POINT!RADIUS",
  "S!VCC!U1!1!1!10.0!20.0!!", "S!GND!U1!2!2!11.0!20.0!!", "S!VCC!C1!1!1!30.0!5.0!!",
  "",
].join("\n");
const fzDesc = "PARTNO\tDESC\tQTY\tLOC\n-\t-\t-\t-\nP1\t10uF\t1\tC1\t\n";
const u32le = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
// Real container layout: [inflatedContent][content zlib][contentZlib+8][inflatedDesc][desc zlib][descZlib+8]
const cz = zlibMod.deflateSync(Buffer.from(fzContent)), dz = zlibMod.deflateSync(Buffer.from(fzDesc));
const container = Buffer.concat([u32le(fzContent.length), cz, u32le(cz.length + 8), u32le(fzDesc.length), dz, u32le(dz.length + 8)]);
ok("detect + parse FZ (default key)", () => {
  const enc = fz.rc6Feedback(new Uint8Array(container), fz.FZ_DEFAULT_KEY, true);
  const d = detect(enc);
  assert.equal(d.id, "fz");
  const b = fz.parse(enc);
  expectShape(b, { comps: 2, pins: 3, nets: 2, outline: 0 });
  assert.equal(b.components.find((c) => c.ref === "C1").side, "bottom");
  assert.ok(Math.abs(b.pins[0].x - 10) < 1e-9); // millimeters unit line: 10.0 -> 10 mm
});
ok("parse CAE (its own key) and plain decoded content", () => {
  const enc = fz.rc6Feedback(new Uint8Array(container), fz.CAE_DEFAULT_KEY, true);
  assert.match(detect(enc).name, /CAE/);
  expectShape(fz.parse(enc), { comps: 2, pins: 3, nets: 2, outline: 0 });
  assert.equal(detect(bytes(fzContent)).id, "fz");
  expectShape(fz.parse(bytes(fzContent)), { comps: 2, pins: 3, nets: 2, outline: 0 });
});
ok("FZ with an unknown key is refused", () => {
  const rnd = new Uint8Array(200).map((_, i) => (i * 37 + 11) & 255);
  assert.throws(() => fz.parse(rnd), /key|framing|FZ/);
});

const cstBuf = (() => {
  const parts = ["U1", "R1"], nets = ["VCC", "GND"];
  const out = [];
  const i16 = (v) => { const b = Buffer.alloc(2); b.writeInt16LE(v); out.push(b); };
  const raw = (b) => out.push(Buffer.from(b));
  i16(parts.length); raw([0, 0, 0, 0]); i16(4); raw(Buffer.from("CDev"));
  parts.forEach((p, i) => { raw([p.length]); raw(Buffer.from(p)); raw([0, 0, 0, 0]); raw([i === 0 ? 0x0c : 0x01]); raw([0, 0, 0, 0]); i16(i === parts.length - 1 ? nets.length : 0); });
  nets.forEach((n) => { raw([n.length]); raw(Buffer.from(n)); });
  raw([0, 0]); // unknown data
  i16(3); raw([0, 0, 0, 0]); i16(4); raw(Buffer.from("CPad"));
  [[0, 0, 100, 200], [0, 1, 150, 200], [1, 0, 400, 300]].forEach(([part, net, x, y], i) => { i16(part); i16(i); i16(net); i16(x); i16(y); i16(0); raw([0, 0, 0, 0]); });
  return new Uint8Array(Buffer.concat(out));
})();
ok("detect + parse CST", () => {
  assert.equal(detect(cstBuf).id, "cst");
  const b = cst.parse(cstBuf);
  expectShape(b, { comps: 2, pins: 3, nets: 2, outline: 0 });
  assert.ok(Math.abs(b.pins[0].x - 2.54) < 1e-9); // 100 mil -> 2.54 mm
});


/* ---- Altium (ASCII and binary compound file) ---- */
const altium = require("./altium.js");
const altiumAscii = [
  "|HEADER=Protel for Windows - PCB 3.0 ASCII File",
  "|RECORD=Board|KIND=Protel_Advanced_PCB|VX0=0mil|VY0=0mil|KIND0=0|VX1=2000mil|VY1=0mil|KIND1=0|VX2=2000mil|VY2=1000mil|KIND2=0|VX3=0mil|VY3=1000mil|KIND3=0",
  "|RECORD=Net|NAME=VCC", "|RECORD=Net|NAME=GND",
  "|RECORD=Component|SOURCEDESIGNATOR=R1|PATTERN=R0603|LAYER=TOP|X=500mil|Y=500mil|ROTATION=0",
  "|RECORD=Component|SOURCEDESIGNATOR=C1|PATTERN=C0603|LAYER=BOTTOM|X=1500mil|Y=500mil",
  "|RECORD=Pad|NAME=1|COMPONENT=0|NET=0|LAYER=TOP|X=450mil|Y=500mil|XSIZE=40mil|YSIZE=40mil|SHAPE=RECTANGLE",
  "|RECORD=Pad|NAME=2|COMPONENT=0|NET=1|LAYER=TOP|X=550mil|Y=500mil|XSIZE=40mil|YSIZE=40mil|SHAPE=ROUND",
  "|RECORD=Pad|NAME=1|COMPONENT=1|NET=0|LAYER=BOTTOM|X=1500mil|Y=500mil|XSIZE=40mil|YSIZE=40mil|SHAPE=ROUND",
  "",
].join("\n");
ok("detect + parse Altium ASCII", () => {
  assert.equal(detect(bytes(altiumAscii)).id, "altium");
  const b = altium.parse(bytes(altiumAscii));
  expectShape(b, { comps: 2, pins: 3, nets: 2, outline: 4 });
  assert.equal(b.components[1].side, "bottom");
  assert.equal(b.nets.find((n) => n.name === "VCC").pinIds.length, 2);
  assert.ok(Math.abs(b.pins[0].x - 11.43) < 1e-9); // 450 mil -> 11.43 mm
});

/**
 * Minimal MS-CFB v3 writer for tests. tree = { name: Buffer | { child: Buffer | {...} } }.
 * Every stream is kept in the mini-stream (each must be under 4096 bytes), which exercises the reader's mini-FAT path.
 */
function buildCfb(tree) {
  const S = 512, NIL = 0xffffffff, END = 0xfffffffe;
  const flat = [{ name: "Root Entry", type: 5, kids: [] }];
  const mini = [], miniFat = [];
  const add = (node, parentIdx) => {
    const ids = [];
    for (const [name, v] of Object.entries(node)) {
      const idx = flat.length;
      if (Buffer.isBuffer(v)) {
        const n = Math.max(1, Math.ceil(v.length / 64)), start = miniFat.length;
        const padded = Buffer.alloc(n * 64); v.copy(padded); mini.push(padded);
        for (let i = 0; i < n; i++) miniFat.push(i + 1 < n ? start + i + 1 : END);
        flat.push({ name, type: 2, start: v.length ? start : END, size: v.length, kids: [] });
      } else { flat.push({ name, type: 1, start: 0, size: 0, kids: [] }); }
      ids.push(idx);
      if (!Buffer.isBuffer(v)) add(v, idx);
    }
    // siblings form a right-leaning chain; the parent's child is the first
    ids.forEach((id, i) => { flat[id].right = i + 1 < ids.length ? ids[i + 1] : NIL; flat[id].left = NIL; });
    flat[parentIdx].child = ids.length ? ids[0] : NIL;
  };
  add(tree, 0);
  const miniBuf = Buffer.concat(mini.length ? mini : [Buffer.alloc(64)]);
  const pad = (b) => Buffer.concat([b, Buffer.alloc((S - (b.length % S)) % S)]);
  const miniData = pad(miniBuf);
  const miniFatBuf = Buffer.alloc(S, 0xff); miniFat.forEach((v, i) => miniFatBuf.writeUInt32LE(v >>> 0, i * 4));
  const dirBufs = flat.map((e, i) => {
    const b = Buffer.alloc(128), nb = Buffer.from(e.name + "\0", "utf16le");
    nb.copy(b, 0); b.writeUInt16LE(nb.length, 64); b[66] = e.type; b[67] = 1;
    b.writeUInt32LE((e.left === undefined ? NIL : e.left) >>> 0, 68); b.writeUInt32LE((e.right === undefined ? NIL : e.right) >>> 0, 72); b.writeUInt32LE((e.child === undefined ? NIL : e.child) >>> 0, 76);
    b.writeUInt32LE(i === 0 ? 0 : (e.start || 0) >>> 0, 116); b.writeUInt32LE(i === 0 ? miniBuf.length : e.size, 120);
    return b;
  });
  while (dirBufs.length % 4) { const b = Buffer.alloc(128); b.writeUInt32LE(NIL, 68); b.writeUInt32LE(NIL, 72); b.writeUInt32LE(NIL, 76); dirBufs.push(b); }
  const dirData = pad(Buffer.concat(dirBufs));
  const dirSectors = dirData.length / S, miniSecs = miniData.length / S;
  // sector 0 = FAT, 1..dirSectors = directory, then the mini FAT, then the mini-stream container
  const fat = Buffer.alloc(S, 0xff), setFat = (i, v) => fat.writeUInt32LE(v >>> 0, i * 4);
  setFat(0, 0xfffffffd);
  for (let i = 0; i < dirSectors; i++) setFat(1 + i, i + 1 < dirSectors ? 2 + i : END);
  const miniFatSector = 1 + dirSectors, miniStart = miniFatSector + 1;
  setFat(miniFatSector, END);
  for (let i = 0; i < miniSecs; i++) setFat(miniStart + i, i + 1 < miniSecs ? miniStart + i + 1 : END);
  dirData.writeUInt32LE(miniStart, 116);
  const header = Buffer.alloc(S, 0);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(header, 0);
  header.writeUInt16LE(0x3e, 24); header.writeUInt16LE(3, 26); header.writeUInt16LE(0xfffe, 28); header.writeUInt16LE(9, 30); header.writeUInt16LE(6, 32);
  header.writeUInt32LE(1, 44); header.writeUInt32LE(1, 48); header.writeUInt32LE(4096, 56); header.writeUInt32LE(miniFatSector, 60); header.writeUInt32LE(1, 64);
  header.writeUInt32LE(END, 68); header.writeUInt32LE(0, 72);
  for (let i = 0; i < 109; i++) header.writeUInt32LE(i === 0 ? 0 : NIL, 76 + i * 4);
  return new Uint8Array(Buffer.concat([header, fat, dirData, miniFatBuf, miniData]));
}
const blk = (b) => { const h = Buffer.alloc(4); h.writeUInt32LE(b.length); return Buffer.concat([h, b]); };
const propBlock = (t) => blk(Buffer.concat([Buffer.from(t, "latin1"), Buffer.from([0])]));
const padRecord = (designator, layer, net, comp, xMil, yMil) => {
  const main = Buffer.alloc(120);
  main[0] = layer; main.writeUInt16LE(net, 3); main.writeUInt16LE(comp, 7);
  main.writeInt32LE(xMil * 10000, 13); main.writeInt32LE(yMil * 10000, 17);
  main.writeInt32LE(400000, 21); main.writeInt32LE(400000, 25); main.writeInt32LE(400000, 37); main.writeInt32LE(400000, 41);
  main[49] = 1; main[51] = 1; main[62] = 0;
  const name = Buffer.concat([Buffer.from([designator.length]), Buffer.from(designator)]);
  return Buffer.concat([Buffer.from([2]), blk(name), blk(Buffer.alloc(4)), blk(Buffer.alloc(4)), blk(Buffer.alloc(4)), blk(main), blk(Buffer.alloc(4))]);
};
const count32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const altiumBin = () => buildCfb({
  Nets6: { Data: Buffer.concat([propBlock("|NAME=VCC"), propBlock("|NAME=GND")]), Header: count32(2) },
  Components6: { Data: propBlock("|SOURCEDESIGNATOR=R1|PATTERN=R0603|LAYER=TOP|X=500mil|Y=500mil|ROTATION=0"), Header: count32(1) },
  Pads6: { Data: Buffer.concat([padRecord("1", 1, 0, 0, 450, 500), padRecord("2", 1, 1, 0, 550, 500)]), Header: count32(2) },
});
ok("detect + parse Altium binary PcbDoc (compound file)", () => {
  const file = altiumBin();
  assert.equal(detect(file).id, "altium");
  const b = altium.parse(file);
  expectShape(b, { comps: 1, pins: 2, nets: 2, outline: 0 });
  assert.ok(Math.abs(b.pins[0].x - 11.43) < 1e-6); // 450 mil -> 11.43 mm
  assert.equal(b.nets.find((n) => n.name === "VCC").pinIds.length, 1);
});
ok("Altium binary rejects a non-Altium compound file and a count mismatch", () => {
  assert.throws(() => altium.parse(buildCfb({ Other: Buffer.from("x") })), /not an Altium PCB document/);
  const bad = buildCfb({ Nets6: { Data: propBlock("|NAME=VCC"), Header: count32(5) }, Components6: { Data: propBlock("|SOURCEDESIGNATOR=R1|LAYER=TOP|X=0mil|Y=0mil") }, Pads6: { Data: Buffer.alloc(0) } });
  assert.throws(() => altium.parse(bad), /declares 5 records/);
});

const gencad = require("./gencad.js");
const ipc356 = require("./ipc356.js");
const gencadText = [
  "$HEADER", "GENCAD 1.4", "UNITS MM", "$ENDHEADER",
  "$BOARD", "LINE 0 0 20 0", "LINE 20 0 20 10", "LINE 20 10 0 10", "LINE 0 10 0 0", "$ENDBOARD",
  "$PADS", "PAD P1 ROUND 0", "CIRCLE 0 0 0.4", "$ENDPADS",
  "$PADSTACKS", "PADSTACK PS1 0", "PAD P1 TOP 0 0", "$ENDPADSTACKS",
  "$SHAPES", "SHAPE R0603", "PIN 1 PS1 -1 0 TOP 0 0", "PIN 2 PS1 1 0 TOP 0 0", "$ENDSHAPES",
  "$COMPONENTS", "COMPONENT R1", "PLACE 5 5", "LAYER TOP", "ROTATION 90", "SHAPE R0603 0 0", "$ENDCOMPONENTS",
  "$SIGNALS", "SIGNAL VCC", "NODE R1 1", "SIGNAL GND", "NODE R1 2", "$ENDSIGNALS",
].join("\n");
ok("detect + parse GenCAD 1.4 (rotation, nets, outline)", () => {
  const f = bytes(gencadText);
  assert.equal(detect(f).id, "gencad"); assert.equal(detect(f).supported, true);
  const b = gencad.parse(f);
  expectShape(b, { comps: 1, pins: 2, nets: 2, outline: 4 });
  const p1 = b.pins.find((p) => p.number === "1"); // (-1,0) rotated 90 deg about (5,5) -> (5,4)
  assert.ok(Math.abs(p1.x - 5) < 1e-9 && Math.abs(p1.y - 4) < 1e-9);
  assert.equal(p1.net, "VCC");
  assert.ok(Math.abs(p1.radius - 0.4) < 1e-9);
});
ok("GenCAD rejects unknown shape and wrong version", () => {
  assert.throws(() => gencad.parse(bytes(gencadText.replace("SHAPE R0603 0 0", "SHAPE NOPE 0 0"))), /not defined/);
  assert.throws(() => gencad.parse(bytes(gencadText.replace("GENCAD 1.4", "GENCAD 1.3"))), /1\.4/);
});
const rec = (op, net, ref, pin, hole, acc, x, y, sx, sy, rot) =>
  (op + net.padEnd(14) + "   " + ref.padEnd(6) + "-" + pin.padEnd(4) + " " + hole.padEnd(6) + acc.padEnd(3) + x.padEnd(8) + y.padEnd(8) + sx.padEnd(5) + sy.padEnd(5) + rot.padEnd(4)).replace(/\s+$/, "");
const ipcText = [
  "C  IPC-D-356 test", "P  JOB demo", "P  UNITS CUST 0",
  rec("327", "VCC", "R1", "1", "", "A01", "X+010000", "Y+020000", "X0300", "Y0400", "R000"),
  rec("327", "GND", "R1", "2", "", "A01", "X+012000", "Y+020000", "X0300", "Y0400", "R000"),
  rec("317", "VCC", "J1", "1", "D0300P", "A00", "X+050000", "Y+020000", "X0600", "Y0000", "R000"),
  rec("317", "VCC", "VIA", "", "D0200P", "A00", "X+030000", "Y+030000", "X0400", "Y0000", "R000"),
  "999",
].join("\n");
ok("detect + parse IPC-D-356 (units, vias skipped, round vs rect pads)", () => {
  const f = bytes(ipcText);
  assert.equal(detect(f).id, "ipc356");
  const b = ipc356.parse(f);
  expectShape(b, { comps: 2, pins: 3, nets: 2, outline: 0 });
  const r1 = b.pins.find((p) => p.componentRef === "R1" && p.number === "1");
  assert.ok(Math.abs(r1.x - 25.4) < 1e-9 && Math.abs(r1.y - 50.8) < 1e-9); // 10000 x 0.0001 in = 1 in
  assert.ok(Math.abs(r1.radius - 0.381) < 1e-9); // min(300,400) x 0.00254 / 2
  assert.ok(b.warnings.some((w) => /vias were counted/.test(w)));
});
ok("IPC-D-356 rejects an unknown UNITS record", () => {
  assert.throws(() => ipc356.parse(bytes(ipcText.replace("CUST 0", "WEIRD 9"))), /UNITS/);
});

const ipc2581 = require("./ipc2581.js");
const ipc2581Text = (units) => `<?xml version="1.0"?>
<IPC-2581 revision="C" xmlns="http://webstds.ipc.org/2581"><Content roleRef="Owner"/>
<Ecad name="D"><CadHeader units="${units}"/><Step name="board" type="BOARD">
<Profile><Polygon><PolyBegin x="0" y="0"/><PolyStepSegment x="50" y="0"/><PolyStepSegment x="50" y="40"/><PolyStepSegment x="0" y="40"/><PolyStepSegment x="0" y="0"/></Polygon></Profile>
<Package name="R0603"><Pin number="1"><Location x="-0.8" y="0"/></Pin><Pin number="2"><Location x="0.8" y="0"/></Pin></Package>
<Component refDes="R1" packageRef="R0603" layerRef="TOP"><Xform rotation="90"/><Location x="10" y="10"/></Component>
<Component refDes="C1" packageRef="R0603" layerRef="BOTTOM"><Xform mirror="true"/><Location x="30" y="20"/></Component>
<LogicalNet name="VCC"><PinRef componentRef="R1" pin="1"/><PinRef componentRef="C1" pin="1"/></LogicalNet>
<LogicalNet name="GND"><PinRef componentRef="R1" pin="2"/></LogicalNet>
</Step></Ecad></IPC-2581>`;
ok("detect + parse IPC-2581 (rotation, mirror, bottom side, nets, profile)", () => {
  const f = bytes(ipc2581Text("MILLIMETER"));
  assert.equal(detect(f).id, "ipc2581"); assert.equal(detect(f).supported, true);
  const b = ipc2581.parse(f);
  expectShape(b, { comps: 2, pins: 4, nets: 2, outline: 4 });
  const r1p1 = b.pins.find((p) => p.componentRef === "R1" && p.number === "1"); // (-0.8,0) rot 90 -> (0,-0.8) + (10,10)
  assert.ok(Math.abs(r1p1.x - 10) < 1e-9 && Math.abs(r1p1.y - 9.2) < 1e-9);
  const c1p1 = b.pins.find((p) => p.componentRef === "C1" && p.number === "1"); // mirrored -> (+0.8,0)
  assert.ok(Math.abs(c1p1.x - 30.8) < 1e-9); assert.equal(c1p1.side, "bottom");
  assert.equal(r1p1.net, "VCC");
});
ok("IPC-2581 converts inches and rejects missing units", () => {
  const b = ipc2581.parse(bytes(ipc2581Text("INCH")));
  assert.ok(Math.abs(b.components.find((c) => c.ref === "R1").position.x - 254) < 1e-6);
  assert.throws(() => ipc2581.parse(bytes(ipc2581Text("FURLONG"))), /units/);
});

const { buildBoard } = require("./model.js");
const seq = require("../sequence_charging.js");
ok("charging sequence: BQ24780S steps carry voltages, checklist is separate", () => {
  const parts = [], pins = [];
  const part = (ref, value, nets) => { parts.push({ key: ref, ref, value, position: { x: 0, y: 0 } }); Object.entries(nets).forEach(([n, net]) => pins.push({ part: ref, number: n, net, x: 0, y: 0 })); };
  part("PJ2", "JACK", { 1: "VA", 2: "GND" });
  part("PR31", "866K_1%", { 1: "VA", 2: "ACDET" });
  part("PR211", "137K_1%", { 1: "ACDET", 2: "GND" });
  part("PU1", "BQ24780SRUYR", { 1: "+VIN", 2: "N_ACP", 4: "ACDRV", 5: "ACIN", 6: "ACDET", 11: "MBDATA", 12: "MBCLK", 18: "BATDRV", 19: "BAT-V", 20: "CHG", 21: "ILIM", 23: "DL", 24: "REGN", 26: "DH", 27: "LX", 28: "VCC" });
  part("PR39", "100K", { 1: "REGN", 2: "ACIN" });
  part("PR40", "100K", { 1: "ACIN", 2: "GND" });
  part("U37", "IT8987E", { 72: "ACIN", 110: "MBCLK", 111: "MBDATA", 26: "+3VPCU" });
  part("PR29", "4.02K", { 1: "GATE", 2: "ACDRV" });
  part("PQ1", "FET", { 4: "GATE", 5: "VA", 1: "N_ACP" });
  part("PR3", "0.01_1%", { 1: "N_ACP", 2: "+VIN" });
  part("PR204", "316K", { 1: "ILIM", 2: "+3VPCU" });
  part("PR206", "100K", { 1: "ILIM", 2: "GND" });
  part("PQ30", "FET", { 4: "DH", 5: "+VIN", 1: "LX" });
  part("PQ29", "FET", { 4: "DL", 5: "LX", 1: "GND" });
  part("PL5", "6.8uH", { 1: "LX", 2: "CHG" });
  part("PR209", "0.01_1%", { 1: "CHG", 2: "BAT-V" });
  part("PJ1", "BATT", { 7: "BAT-V", 3: "BD", 4: "BC" });
  part("PR13", "100", { 1: "BD", 2: "MBDATA" });
  part("PR12", "100", { 1: "BC", 2: "MBCLK" });
  part("R1", "10K", { 1: "MBDATA", 2: "+3VPCU" });
  part("R2", "10K", { 1: "MBCLK", 2: "+3VPCU" });
  part("PQ2", "FET", { 4: "BATDRV", 5: "+VIN", 1: "CHG" });
  part("PR16", "20", { 1: "VCC", 2: "VD" });
  part("PD9002", "BAT54C", { 1: "BAT-V", 2: "VA", 3: "VD" });
  part("PC9", "2.2u", { 1: "REGN", 2: "GND" });
  const r = seq.build(buildBoard({ format: "t", parts, pins }), { adapter: 19 });
  assert.equal(r.steps.length, 9);
  assert.ok(r.steps.every((s) => /V|voltage/.test(s.expect)), "every step has an expected voltage");
  assert.match(r.steps[1].expect, /2\.6 V/); // 19 x 137 / 1003 = 2.595
  assert.match(r.steps[1].expect, /17\.6 V/);
  assert.match(r.steps[3].expect, /ACIN = 3 V/);
  assert.match(r.steps[7].expect, /0\.79 V → max ≈ 4\.0 A/);
  assert.match(r.steps[6].detail, /PJ1 pin 3 via PR13/);
  const md = seq.toMarkdown(r);
  assert.ok(md.indexOf("## Sequence") < md.indexOf("## What to measure"));
  assert.ok(r.checks.length >= 10);
  assert.equal(seq.nameVolts("+3VPCU"), 3.3); assert.equal(seq.nameVolts("+1V8_AON"), 1.8); assert.equal(seq.nameVolts("+1.05V_LAN"), 1.05);
});

console.log(`\n${passed} checks passed.`);
