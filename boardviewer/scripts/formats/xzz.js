/* formats/xzz.js
 * XZZ PCB adapter: wraps the skill's existing XZZ parsers (raw_parser.js +
 * part_data_parser.js + obdata_parser.js, which need a global CryptoJS) and
 * emits the normalized board model (formats/model.js).
 *
 * Coordinates: XZZ stores 1/10000 mil, so one raw unit = 2.54e-6 mm (the same
 * factor TRACE Boardviewer uses). buildBoard applies it, so the board comes out
 * in millimetres instead of raw file units.
 *
 * Side: the XZZ part records carry no Top/Bottom flag, so every component is
 * reported on top with a warning — the honest limitation, same as TRACE.
 */
"use strict";

const path = require("path");
const { buildBoard } = require("./model.js");

const UNITS_TO_MM = 2.54e-6; // 1 raw unit = 1/10000 mil
const OUTLINE_LAYER = 28;
const ARC_TOL = 20000; // ~0.05 mm in raw units, for stitching edge segments into loops

let RawPCBParser = null;
function loadParsers() {
  if (RawPCBParser) return;
  const dir = path.join(__dirname, "..");
  // crypto-js may be installed in scripts/ or up the tree; try both.
  let CryptoJS;
  for (const c of ["crypto-js", path.join(dir, "node_modules", "crypto-js")]) {
    try { CryptoJS = require(c); break; } catch (_) { /* next */ }
  }
  if (!CryptoJS) throw new Error("crypto-js is not installed. Run `npm install crypto-js` in the scripts folder.");
  global.CryptoJS = CryptoJS;
  global.PartDataParser = require(path.join(dir, "part_data_parser.js"));
  global.ObdataParser = require(path.join(dir, "obdata_parser.js"));
  RawPCBParser = require(path.join(dir, "raw_parser.js"));
}

const close = (p, q) => Math.abs(p.x - q.x) <= ARC_TOL && Math.abs(p.y - q.y) <= ARC_TOL;

// Chain edge segments that share endpoints into polyline loops.
function stitch(segments) {
  const used = new Array(segments.length).fill(false);
  const loops = [];
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const loop = [segments[i].a, segments[i].b];
    let extended = true;
    while (extended) {
      extended = false;
      const tail = loop[loop.length - 1];
      for (let j = 0; j < segments.length; j++) {
        if (used[j]) continue;
        const s = segments[j];
        if (close(s.a, tail)) { loop.push(s.b); used[j] = true; extended = true; break; }
        if (close(s.b, tail)) { loop.push(s.a); used[j] = true; extended = true; break; }
      }
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

// Sample an arc (center cx,cy; radius r; angles in 1/10000 degree) into segments.
function arcSegments(a) {
  const deg = (d) => (d / 10000) * (Math.PI / 180);
  const s = deg(a.angle_start), e0 = deg(a.angle_end);
  let span = e0 - s;
  while (span <= -Math.PI) span += 2 * Math.PI;
  while (span > Math.PI) span -= 2 * Math.PI;
  const n = 9;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = s + (span * i) / n;
    pts.push({ x: a.x1 + a.r * Math.cos(t), y: a.y1 + a.r * Math.sin(t) });
  }
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) segs.push({ a: pts[i], b: pts[i + 1] });
  return segs;
}

function refOf(parsedData) {
  for (const sb of parsedData.sub_blocks || []) {
    if (sb.type === "sub_type_06" && sb.label && String(sb.label).trim()) return String(sb.label).trim();
  }
  return null;
}

function parse(bytes) {
  loadParsers();
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const data = new RawPCBParser().parse(ab);
  const netMap = data.net_index_map || {};

  // Diode/voltage readings live on the obdata-enriched parts, not on the raw
  // geometry blocks. Join them to geometry pins by (net index, pin name).
  const readings = new Map();
  const oparts = (data.obdata && data.obdata.parts) || {};
  for (const ref of Object.keys(oparts)) {
    const opins = oparts[ref].pins || {};
    for (const pn of Object.keys(opins)) {
      const pi = opins[pn];
      if (!pi) continue;
      if (pi.diode_reading != null || pi.voltage != null) {
        readings.set(pi.net_index + "\u0000" + pn, { diode: pi.diode_reading, voltage: pi.voltage });
      }
    }
  }

  const parts = [];
  const pins = [];
  const edgeSegments = [];
  let partSeq = 0;

  for (const blk of data.main_data_block || []) {
    if (!blk || typeof blk !== "object") continue;
    if ("DATA" in blk) {
      const pd = blk.DATA.parsed_data;
      if (!pd) continue;
      const key = "p" + partSeq++;
      const h = pd.header || {};
      parts.push({
        key,
        ref: refOf(pd) || key,
        side: "top", // XZZ carries no side; all top (see warning)
        position: h.part_x != null ? { x: h.part_x, y: h.part_y } : undefined,
      });
      for (const sb of pd.sub_blocks || []) {
        if (sb.type !== "sub_type_09") continue;
        let netIdx = null, diode = null;
        for (const sp of sb.sub_parts || []) {
          if (sp && sp.type === "pin_sub_type_00") { netIdx = sp.net_index; diode = sp.diode_reading; }
        }
        const r = netIdx != null ? readings.get(netIdx + "\u0000" + sb.pin_name) : undefined;
        pins.push({
          part: key,
          number: sb.pin_name,
          name: sb.pin_name,
          net: netIdx != null ? (netMap[String(netIdx)] || "") : "",
          side: "top",
          x: sb.x,
          y: sb.y,
          diode: (r && r.diode != null) ? r.diode : diode,
          voltage: r ? r.voltage : undefined,
        });
      }
    } else if ("SEGMENT" in blk && blk.SEGMENT.layer === OUTLINE_LAYER) {
      const s = blk.SEGMENT;
      edgeSegments.push({ a: { x: s.x1, y: s.y1 }, b: { x: s.x2, y: s.y2 } });
    } else if ("ARC" in blk && blk.ARC.layer === OUTLINE_LAYER) {
      for (const seg of arcSegments(blk.ARC)) edgeSegments.push(seg);
    }
  }

  const outlines = stitch(edgeSegments);
  const warnings = [
    "XZZ records carry no Top/Bottom side; every component is reported on the top side.",
  ];

  return buildBoard({
    format: "XZZ PCB",
    unitsToMm: UNITS_TO_MM,
    parts,
    pins,
    outlines,
    warnings,
  });
}

module.exports = { id: "xzz", name: "XZZ PCB", parse };
