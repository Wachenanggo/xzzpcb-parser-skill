/* formats/ipc356.js
 * IPC-D-356 / 356A bare-board test netlist. Fixed 80-column records:
 *   1-3 op code (317 through-hole, 327 surface-mount, 367 tooling, 999 end;
 *       leading 0 = continuation)   4-17 net   21-26 reference   27 "-"
 *   28-31 pin   33-38 D<hole>P|U   39-41 A<access>   42-49 X<signed 6 digits>
 *   50-57 Y<signed 6 digits>   58-62 X size   63-67 Y size   68-71 R<rot>
 * Parameter record "P  UNITS CUST 0" (0.0001 inch, default), CUST 1 or SI
 * (0.001 mm). Layout follows TRACE Boardviewer's ipc356-reader.ts (MIT).
 *
 * The file has pads and nets only: no outline, no component bodies. Each
 * reference designator becomes one part placed at the centre of its pads;
 * the board outline is left empty (the viewer draws the pad extent).
 * Access side: 01 top, the highest access code in the file bottom, 00 both.
 *
 * Coverage note: tested on synthetic files; only UNITS CUST 0 is known to
 * match real writers.
 */
"use strict";

const { buildBoard } = require("./model.js");

const MM = { "CUST 0": 0.00254, "CUST 1": 0.001, SI: 0.001 };

function looksLike(text) {
  const head = text.slice(0, 64 * 1024).split(/\r\n|\n|\r/).slice(0, 400);
  let rec = 0;
  for (const l of head) if (/^(317|327|367)/.test(l) && l.length >= 40) rec++;
  return rec > 0 && head.some((l) => /^(C|P)\s/.test(l) || /IPC-D-356/i.test(l));
}

const signed = (s) => { const v = String(s).trim(); return /^[+-]?\d+$/.test(v) ? Number(v) : NaN; };

function record(line, no) {
  const op = line.slice(0, 3);
  const cont = op[0] === "0";
  const code = cont ? "3" + op.slice(1) : op;
  const kind = code === "317" ? "th" : code === "327" ? "smd" : "tool";
  const fixed = /A\d\d/.test(line.slice(38, 41)) || /X[+-]?\d/.test(line.slice(41, 49));
  let f;
  if (fixed) {
    const sizeX = line.slice(57, 62).match(/X\s*(\d+)/), sizeY = line.slice(62, 67).match(/Y\s*(\d+)/), rot = line.slice(67, 71).match(/R\s*(\d+)/);
    f = {
      net: line.slice(3, 17).trim(), ref: line.slice(20, 26).trim(), pin: line.slice(27, 31).trim(),
      access: (line.slice(38, 41).match(/A(\d\d)/) || [])[1],
      x: signed(line.slice(42, 49)), y: signed(line.slice(50, 57)),
      sx: sizeX ? Number(sizeX[1]) : 0, sy: sizeY ? Number(sizeY[1]) : 0, rot: rot ? Number(rot[1]) : 0,
    };
  } else {
    // relaxed: split on blanks, find X/Y tokens
    const t = line.slice(3).trim().split(/\s+/);
    const xi = t.findIndex((s) => /^X[+-]?\d+$/.test(s)), yi = t.findIndex((s) => /^Y[+-]?\d+$/.test(s));
    if (xi < 0 || yi < 0) throw new Error(`IPC-D-356 line ${no}: cannot read X/Y coordinates.`);
    const rp = t[2] && t[2].split("-");
    f = { net: t[0], ref: rp ? rp[0] : "", pin: rp ? rp.slice(1).join("-") : "", access: (t.find((s) => /^A\d\d$/.test(s)) || "").slice(1) || undefined, x: signed(t[xi].slice(1)), y: signed(t[yi].slice(1)), sx: 0, sy: 0, rot: 0 };
  }
  if (!Number.isFinite(f.x) || !Number.isFinite(f.y)) throw new Error(`IPC-D-356 line ${no}: bad coordinate.`);
  return { kind, cont, ...f, access: f.access === undefined ? undefined : Number(f.access) };
}

function parse(bytes) {
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
  if (!looksLike(text)) return null;
  let mm = 0.00254;
  const warnings = [];
  let sawUnits = false, job = "";
  const feats = [];
  text.split(/\r\n|\n|\r/).forEach((line, i) => {
    if (!line.trim()) return;
    if (/^P\s/.test(line)) {
      const u = line.match(/UNITS\s+(.*)$/i);
      if (u) {
        const code = u[1].trim().toUpperCase().replace(/\s+/g, " ");
        if (!(code in MM)) throw new Error(`IPC-D-356: UNITS record "${code.slice(0, 40)}" is not CUST 0, CUST 1 or SI.`);
        mm = MM[code]; sawUnits = true;
      }
      const j = line.match(/JOB\s+(.*)$/i); if (j) job = j[1].trim();
      return;
    }
    if (/^(C|\s*$)/.test(line) && !/^(317|327|367|017|027|067)/.test(line)) return;
    if (/^999/.test(line)) return;
    if (/^(317|327|367|017|027|067)/.test(line)) feats.push({ ...record(line, i + 1), line: i + 1 });
  });
  if (!feats.length) throw new Error("IPC-D-356: no test records.");
  if (!sawUnits) warnings.push("No UNITS record; coordinates read as 0.0001 inch (UNITS CUST 0).");

  let maxAccess = 0;
  for (const f of feats) if (f.access && f.access > maxAccess) maxAccess = f.access;
  const sideOf = (f) => (f.access === 0 ? "both" : f.access === 1 ? "top" : f.access === undefined ? (f.kind === "smd" ? "top" : "both") : f.access === maxAccess ? "bottom" : "both");

  const partMap = new Map(), pins = [];
  let tooling = 0, vias = 0, merged = 0;
  const seen = new Set();
  let last = null;
  for (const f of feats) {
    if (f.cont && last) { f.net = f.net || last.net; f.ref = f.ref || last.ref; f.pin = f.pin || last.pin; }
    last = f;
    if (f.kind === "tool") { tooling++; continue; }
    if (f.ref.toUpperCase() === "VIA" || !f.ref) { vias++; continue; }
    const net = f.net.toUpperCase() === "N/C" ? "" : f.net;
    const key = `${f.ref}\0${f.pin}\0${f.x}\0${f.y}`;
    if (seen.has(key)) { merged++; continue; }
    seen.add(key);
    const side = sideOf(f);
    const p = partMap.get(f.ref) || partMap.set(f.ref, { key: f.ref, ref: f.ref, sides: new Set(), xs: 0, ys: 0, n: 0, smd: new Set() }).get(f.ref);
    p.sides.add(side); if (f.kind === "smd") p.smd.add(side);
    p.xs += f.x * mm; p.ys += f.y * mm; p.n++;
    const diam = f.sx > 0 || f.sy > 0 ? Math.max(f.sx, f.sy) * mm : 0;
    const small = f.sx > 0 && f.sy > 0 ? Math.min(f.sx, f.sy) * mm : diam;
    pins.push({ part: f.ref, number: f.pin, name: f.pin, net, side, x: f.x * mm, y: f.y * mm, ...(small ? { radius: small / 2 } : {}) });
  }
  if (!pins.length) throw new Error("IPC-D-356: no component pads (only vias or tooling).");
  const parts = [...partMap.values()].map((p) => {
    const sides = p.smd.size ? p.smd : p.sides;
    return { key: p.key, ref: p.ref, side: sides.size === 1 ? [...sides][0] : "both", position: { x: p.xs / p.n, y: p.ys / p.n } };
  });
  if (vias) warnings.push(`${vias} vias were counted and not shown.`);
  if (tooling) warnings.push(`${tooling} tooling features were skipped.`);
  if (merged) warnings.push(`${merged} duplicate pad records were merged.`);
  warnings.push("IPC-D-356 has no outline or component bodies; parts are placed at the centre of their pads.");

  return buildBoard({ format: "IPC-D-356" + (job ? ` (${job})` : ""), unitsToMm: 1, parts, pins, outlines: [], warnings });
}

module.exports = { id: "ipc356", name: "IPC-D-356 test netlist", parse, looksLike };
