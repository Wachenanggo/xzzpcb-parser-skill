/* formats/ipc2581.js
 * IPC-2581 (rev B/C) XML reader. Element names follow TRACE Boardviewer's
 * ipc2581.ts (MIT): Ecad/CadHeader units (MILLIMETER, MICRON, INCH), first
 * Step with Package/Pin/Location, Component (refDes, packageRef, layerRef,
 * Xform, Location), LogicalNet/PinRef, Profile/Polygon outline.
 * Transform order: mirror (x -> -x), then counter-clockwise rotation, then
 * offset. Not read: traces, planes, silkscreen, stackup, BOM, user-defined
 * pad primitives (pins have a point position and no pad radius).
 *
 * Coverage note: tested on synthetic files only.
 */
"use strict";

const { buildBoard } = require("./model.js");
const { readXml } = require("./eagle.js");
const { stitch } = require("./kicad.js");

const local = (t) => t.slice(t.indexOf(":") + 1);
const kids = (n, t) => (n ? n.kids.filter((k) => local(k.tag) === t) : []);
const kid = (n, t) => kids(n, t)[0];
const find = (n, t, out = []) => { for (const k of n.kids) { if (local(k.tag) === t) out.push(k); find(k, t, out); } return out; };
const num = (v, d = 0) => { if (v === undefined || v === "") return d; const x = Number(v); if (!Number.isFinite(x)) throw new Error(`IPC-2581: bad number "${String(v).slice(0, 20)}".`); return x; };
const UNITS = { MILLIMETER: 1, MICRON: 0.001, INCH: 25.4 };

function xf(p, t, off) {
  let x = p.x, y = p.y;
  if (t && t.mirror) x = -x;
  const a = (((t && t.rot) || 0) * Math.PI) / 180;
  return { x: off.x + x * Math.cos(a) - y * Math.sin(a), y: off.y + x * Math.sin(a) + y * Math.cos(a) };
}
const xform = (node) => { const x = kid(node, "Xform"); return x ? { rot: num(x.a.rotation), mirror: x.a.mirror === "true" } : null; };
const loc = (node) => { const l = kid(node, "Location"); return l ? { x: num(l.a.x), y: num(l.a.y) } : { x: 0, y: 0 }; };

function polygon(poly, s) {
  const pts = [];
  for (const k of poly.kids) {
    const t = local(k.tag);
    const p = { x: num(k.a.x) * s, y: num(k.a.y) * s };
    if (t === "PolyBegin" || t === "PolyStepSegment") pts.push(p);
    else if (t === "PolyStepCurve") {
      const prev = pts[pts.length - 1], c = { x: num(k.a.centerX) * s, y: num(k.a.centerY) * s }, cw = k.a.clockwise === "true";
      if (!prev) throw new Error("IPC-2581: arc without a start point.");
      const a0 = Math.atan2(prev.y - c.y, prev.x - c.x), a1 = Math.atan2(p.y - c.y, p.x - c.x), r = Math.hypot(prev.x - c.x, prev.y - c.y);
      let d = a1 - a0;
      if (cw) { while (d >= 0) d -= 2 * Math.PI; } else { while (d <= 0) d += 2 * Math.PI; }
      const steps = Math.max(2, Math.ceil(Math.abs(d) / (Math.PI / 32)));
      for (let i = 1; i < steps; i++) pts.push({ x: c.x + r * Math.cos(a0 + (d * i) / steps), y: c.y + r * Math.sin(a0 + (d * i) / steps) });
      pts.push(p);
    }
  }
  return pts;
}

function parse(bytes) {
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8").replace(/^﻿/, "");
  if (!/<(?:\w+:)?IPC-2581[\s>]/.test(text.slice(0, 65536))) return null;
  let doc;
  try { doc = readXml(text); } catch (e) { throw new Error(e.message.replace(/^EAGLE:/, "IPC-2581:")); }
  const root = doc.kids.find((k) => local(k.tag) === "IPC-2581");
  const ecad = kid(root, "Ecad");
  if (!ecad) throw new Error("IPC-2581: no Ecad section (this file has no board data).");
  const header = kid(ecad, "CadHeader");
  const unit = header && header.a.units;
  if (!unit || !(unit in UNITS)) throw new Error(`IPC-2581: CadHeader units "${unit || ""}" are missing or unsupported.`);
  const s = UNITS[unit];
  const steps = kids(ecad, "Step");
  const step = steps.find((x) => (x.a.type || "BOARD") === "BOARD") || steps[0];
  if (!step) throw new Error("IPC-2581: no Step.");
  const warnings = [];
  if (steps.length > 1) warnings.push(`File has ${steps.length} steps; only "${step.a.name}" was read.`);

  const packages = new Map();
  for (const pk of kids(step, "Package")) {
    packages.set(pk.a.name, kids(pk, "Pin").map((p, i) => ({ number: p.a.number || p.a.name || String(i + 1), name: p.a.name || p.a.number || "", pos: loc(p), t: xform(p) })));
  }
  const parts = [], pins = [], byPin = new Map();
  for (const c of kids(step, "Component")) {
    const ref = c.a.refDes, def = packages.get(c.a.packageRef);
    if (!ref) throw new Error("IPC-2581: component without refDes.");
    if (!def) throw new Error(`IPC-2581: component ${ref} uses package "${c.a.packageRef}" that is not defined.`);
    const t = xform(c), off = loc(c), side = (c.a.layerRef || "TOP").toUpperCase().includes("BOT") ? "bottom" : "top";
    parts.push({ key: ref, ref, side, position: { x: off.x * s, y: off.y * s } });
    for (const d of def) {
      const p = xf(d.pos, t, off);
      const pin = { part: ref, number: d.number, name: d.name, net: "", x: p.x * s, y: p.y * s, side };
      pins.push(pin); byPin.set(`${ref}\0${d.number}`, pin);
    }
  }
  if (!pins.length) throw new Error("IPC-2581: no component pins.");

  let missing = 0;
  for (const net of kids(step, "LogicalNet")) {
    for (const r of kids(net, "PinRef")) {
      const pin = byPin.get(`${r.a.componentRef}\0${r.a.pin}`);
      if (!pin) { missing++; continue; }
      if (pin.net && pin.net !== net.a.name) throw new Error(`IPC-2581: pin ${r.a.componentRef}.${r.a.pin} is in two nets.`);
      pin.net = net.a.name;
    }
  }
  if (missing) warnings.push(`${missing} net pin references name pins that do not exist and were ignored.`);

  const outlines = [];
  const prof = kid(step, "Profile");
  const poly = prof && kid(prof, "Polygon");
  if (poly) { const pts = polygon(poly, s); const a = pts[0], z = pts[pts.length - 1]; if (pts.length > 1 && Math.hypot(a.x - z.x, a.y - z.y) < 1e-9) pts.pop(); if (pts.length > 2) outlines.push(pts); }
  else warnings.push("No Profile in the step; no board outline is shown.");
  void stitch;
  warnings.push("IPC-2581 pad shapes are not read; pins are points, traces and planes are not drawn.");

  return buildBoard({ format: `IPC-2581${root.a.revision ? " rev " + root.a.revision : ""}`, unitsToMm: 1, parts, pins, outlines, warnings });
}

module.exports = { id: "ipc2581", name: "IPC-2581", parse };
