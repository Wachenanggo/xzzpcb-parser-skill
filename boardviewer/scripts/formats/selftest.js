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

console.log(`\n${passed} checks passed.`);
