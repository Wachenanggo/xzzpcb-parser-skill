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
ok("detect BV2 recognized", () => { const d = detect(bytes("#Layout#\r\n")); assert.equal(d.id, "bv2"); assert.equal(d.supported, false); });
ok("detect KiCad recognized", () => assert.equal(detect(bytes("(kicad_pcb (version 1))")).id, "kicad"));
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

console.log(`\n${passed} checks passed.`);
