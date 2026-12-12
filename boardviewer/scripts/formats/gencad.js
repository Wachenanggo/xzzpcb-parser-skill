/* formats/gencad.js
 * GenCAD 1.4 reader ($HEADER, $BOARD, $PADS, $PADSTACKS, $SHAPES, $COMPONENTS,
 * $SIGNALS). Conventions follow KiCad's published GenCAD exporter and TRACE
 * Boardviewer's gencad.ts (MIT): Y up, arcs counter-clockwise, RECTANGLE is a
 * corner plus size, MIRRORX reflects Y, component LAYER does not mirror
 * coordinates by itself. Units come from $HEADER (MM, INCH, THOU/MIL, USER).
 *
 * Reads outline, shape pins (placed with rotation and mirror), pad radii
 * (round and rectangular pads), component sides and signal nodes. Pad
 * geometry beyond that is approximated by the pad's bounding box.
 *
 * Coverage note: tested on synthetic files, not yet on a real GenCAD export.
 */
"use strict";

const { buildBoard } = require("./model.js");
const { stitch } = require("./kicad.js");

const TAU = Math.PI * 2;
const NUM = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const fail = (m, line) => { throw new Error(`GenCAD${line ? ` line ${line}` : ""}: ${m}`); };

function tokenize(text, line) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    while (i < text.length && /\s/.test(text[i])) i++;
    if (i >= text.length) break;
    if (text[i] !== '"') { const s = i; while (i < text.length && !/\s/.test(text[i])) i++; out.push(text.slice(s, i)); continue; }
    i++;
    let tok = "", closed = false;
    while (i < text.length) {
      const c = text[i++];
      if (c === "\\" && (text[i] === '"' || text[i] === "\\")) tok += text[i++];
      else if (c === '"') { if (text[i] === '"') { tok += '"'; i++; } else { closed = true; break; } }
      else tok += c;
    }
    if (!closed) fail("unterminated quoted field.", line);
    out.push(tok);
  }
  return out;
}

function sections(text) {
  const map = new Map();
  let current = "";
  const lines = text.replace(/^﻿/, "").replace(/\0+$/, "").split(/\r\n|\n|\r/);
  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line || /^(#|;|\/\/)/.test(line)) return;
    if (line.startsWith("$")) {
      const m = line.toUpperCase();
      if (!/^\$[A-Z0-9_]+$/.test(m)) fail("bad section marker.", idx + 1);
      if (m.startsWith("$END")) {
        if (!current || m !== `$END${current}`) fail("mismatched section end.", idx + 1);
        current = "";
      } else {
        if (current) {
          if (current === "HEADER" && m === "$BOARD") current = ""; // legacy header ended at $BOARD
          else fail(`section ${current} is not closed.`, idx + 1);
        }
        current = m.slice(1);
        if (!map.has(current)) map.set(current, []);
      }
      return;
    }
    if (!current) fail("data outside any section.", idx + 1);
    if (/^ATTRIBUTE(?:\s|$)/i.test(line)) {
      // Keep only the part value / part number of a component; other attributes are opaque.
      const m = current === "COMPONENTS" && /"(VALUE|PARTNUMBER)"\s+"([^"]*)"/i.exec(line);
      if (m) map.get(current).push({ t: ["ATTR_" + m[1].toUpperCase(), m[2]], line: idx + 1 });
      return;
    }
    const tokens = tokenize(line, idx + 1);
    tokens[0] = tokens[0].toUpperCase();
    map.get(current).push({ t: tokens, line: idx + 1 });
  });
  if (current) fail(`section ${current} is not closed.`);
  for (const need of ["HEADER", "SHAPES", "COMPONENTS"]) if (!map.has(need)) fail(`missing $${need} section.`);
  return map;
}

const n = (row, i) => { const v = row.t[i]; if (!v || !NUM.test(v)) fail(`bad number in ${row.t[0]}.`, row.line); return Number(v); };

function unitScale(header) {
  const ver = header.filter((r) => r.t[0] === "GENCAD");
  if (ver.length !== 1 || ver[0].t[1] !== "1.4") fail("only GENCAD 1.4 is supported.");
  const u = header.filter((r) => r.t[0] === "UNITS");
  if (u.length !== 1) fail("the $HEADER has no single UNITS record.");
  const unit = (u[0].t[1] || "").toUpperCase();
  if (unit === "MM") return 1;
  if (unit === "INCH") return 25.4;
  if (unit === "THOU" || unit === "MIL" || unit === "MILS") return 0.0254;
  if (unit === "USER") { const per = n(u[0], 2); if (per < 1e-6) fail("bad USER unit divisor."); return 25.4 / per; }
  return fail(`unsupported unit ${unit}.`, u[0].line);
}

function transform(p, rotDeg, mirror, off) {
  const x = p.x * (mirror === "MIRRORY" || mirror === "MIRRORXY" ? -1 : 1);
  const y = p.y * (mirror === "MIRRORX" || mirror === "MIRRORXY" ? -1 : 1);
  const a = (rotDeg * Math.PI) / 180;
  return { x: off.x + x * Math.cos(a) - y * Math.sin(a), y: off.y + x * Math.sin(a) + y * Math.cos(a) };
}

function geometry(row, s) {
  const c = row.t[0];
  const pt = (i) => ({ x: n(row, i) * s, y: n(row, i + 1) * s });
  if (c === "LINE") return [pt(1), pt(3)];
  if (c === "RECTANGLE") {
    const a = pt(1), w = n(row, 3) * s, h = n(row, 4) * s;
    return [a, { x: a.x + w, y: a.y }, { x: a.x + w, y: a.y + h }, { x: a.x, y: a.y + h }, a];
  }
  if (c === "CIRCLE") { const ctr = pt(1), r = n(row, 3) * s; return Array.from({ length: 65 }, (_, i) => ({ x: ctr.x + r * Math.cos((i * TAU) / 64), y: ctr.y + r * Math.sin((i * TAU) / 64) })); }
  // ARC start end center, counter-clockwise
  const a = pt(1), b = pt(3), ctr = pt(5), r = Math.hypot(a.x - ctr.x, a.y - ctr.y);
  if (!r || Math.abs(r - Math.hypot(b.x - ctr.x, b.y - ctr.y)) > Math.max(0.01, r * 0.001)) fail("invalid arc.", row.line);
  const s0 = Math.atan2(a.y - ctr.y, a.x - ctr.x), e0 = Math.atan2(b.y - ctr.y, b.x - ctr.x);
  const sweep = ((e0 - s0 + TAU) % TAU) || TAU, steps = Math.max(2, Math.ceil(sweep / (Math.PI / 32)));
  const pts = Array.from({ length: steps + 1 }, (_, i) => ({ x: ctr.x + r * Math.cos(s0 + (sweep * i) / steps), y: ctr.y + r * Math.sin(s0 + (sweep * i) / steps) }));
  pts[0] = a; pts[pts.length - 1] = b;
  return pts;
}
const GEOM = new Set(["LINE", "ARC", "CIRCLE", "RECTANGLE"]);
const bbox = (pts) => pts.reduce((b, p) => ({ minX: Math.min(b.minX, p.x), minY: Math.min(b.minY, p.y), maxX: Math.max(b.maxX, p.x), maxY: Math.max(b.maxY, p.y) }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });

function parse(bytes) {
  let off = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) off = 3;
  const text = Buffer.from(bytes.buffer, bytes.byteOffset + off, bytes.byteLength - off).toString("utf8");
  if (!/^\s*\$HEADER\b/i.test(text.slice(0, 2048)) && !/\bGENCAD\b/i.test(text.slice(0, 2048))) return null;
  const sec = sections(text);
  const s = unitScale(sec.get("HEADER"));
  const warnings = [];

  const pads = new Map();
  let pad = null, padName = "";
  for (const r of sec.get("PADS") || []) {
    if (r.t[0] === "PAD") { padName = r.t[1]; pad = { pts: [] }; pads.set(padName, pad); }
    else if (GEOM.has(r.t[0]) && pad) pad.pts.push(...geometry(r, s));
  }
  const stacks = new Map();
  let stack = null;
  for (const r of sec.get("PADSTACKS") || []) {
    if (r.t[0] === "PADSTACK") { stack = { pads: [] }; stacks.set(r.t[1], stack); }
    else if (r.t[0] === "PAD" && stack) stack.pads.push({ name: r.t[1], layer: (r.t[2] || "").toUpperCase() });
  }
  const padRadius = (stackName) => {
    const st = stacks.get(stackName);
    const outer = st && (st.pads.find((p) => ["TOP", "ALL", "BOTH", "BOTTOM"].includes(p.layer)) || st.pads[0]);
    const g = outer && pads.get(outer.name);
    if (!g || !g.pts.length) return undefined;
    const b = bbox(g.pts);
    return Math.min(b.maxX - b.minX, b.maxY - b.minY) / 2 || undefined;
  };
  const throughOf = (stackName, pinLayer) => {
    const st = stacks.get(stackName);
    if (pinLayer === "ALL" || pinLayer === "BOTH") return true;
    return !!st && (st.pads.some((p) => p.layer === "ALL" || p.layer === "BOTH") || (st.pads.some((p) => p.layer === "TOP") && st.pads.some((p) => p.layer === "BOTTOM")));
  };

  const shapes = new Map();
  let shape = null;
  for (const r of sec.get("SHAPES")) {
    if (r.t[0] === "SHAPE") { if (shapes.has(r.t[1])) fail(`duplicate shape ${r.t[1]}.`, r.line); shape = { pins: [] }; shapes.set(r.t[1], shape); }
    else if (r.t[0] === "PIN") {
      if (!shape) fail("PIN before SHAPE.", r.line);
      if (r.t.length < 6) fail("PIN needs name, padstack, x, y, layer.", r.line);
      shape.pins.push({ number: r.t[1], stack: r.t[2], pos: { x: n(r, 3) * s, y: n(r, 4) * s }, layer: (r.t[5] || "").toUpperCase(), rot: r.t[6] ? n(r, 6) : 0, mirror: (r.t[7] || "0").toUpperCase() });
    }
  }

  const placements = [];
  let cur = null;
  for (const r of sec.get("COMPONENTS")) {
    const t = r.t;
    if (t[0] === "COMPONENT") {
      if (!t[1]) fail("component without a reference.", r.line);
      cur = { ref: t[1], shape: "", pos: null, side: "top", rot: 0, mirror: "0", device: "", value: "", partNumber: "" };
      placements.push(cur);
    } else if (!cur) continue;
    else if (t[0] === "PLACE") cur.pos = { x: n(r, 1) * s, y: n(r, 2) * s };
    else if (t[0] === "ROTATION") cur.rot = ((n(r, 1) % 360) + 360) % 360;
    else if (t[0] === "LAYER") { const l = (t[1] || "").toUpperCase(); if (!["TOP", "BOTTOM", "ALL", "BOTH"].includes(l)) fail(`unknown component layer ${l}.`, r.line); cur.side = l === "TOP" ? "top" : l === "BOTTOM" ? "bottom" : "both"; }
    else if (t[0] === "SHAPE") { cur.shape = t[1]; cur.mirror = (t[2] || "0").toUpperCase(); }
    else if (t[0] === "DEVICE") cur.device = t[1] || "";
    else if (t[0] === "VALUE") cur.value = t.slice(1).join(" ");
    else if (t[0] === "ATTR_VALUE") cur.value = cur.value || t[1];
    else if (t[0] === "ATTR_PARTNUMBER") cur.partNumber = t[1];
  }
  const devices = new Map();
  let dev = null;
  for (const r of sec.get("DEVICES") || []) {
    if (r.t[0] === "DEVICE") { dev = { value: "", part: "" }; devices.set(r.t[1], dev); }
    else if (dev && r.t[0] === "VALUE") dev.value = r.t.slice(1).join(" ");
    else if (dev && r.t[0] === "PART") dev.part = r.t.slice(1).join(" ");
  }
  if (!placements.length) fail("no components.");

  const parts = [], pins = [], seen = new Set();
  const byNode = new Map();
  for (const pl of placements) {
    if (!pl.pos) fail(`component ${pl.ref} has no PLACE record.`);
    const def = shapes.get(pl.shape);
    if (!def) fail(pl.shape ? `component ${pl.ref} uses shape "${pl.shape}" that is not defined.` : `component ${pl.ref} names no shape.`);
    if (seen.has(pl.ref)) continue; // identical repeated definitions are tolerated
    seen.add(pl.ref);
    const d = devices.get(pl.device);
    const value = pl.value || (d && (d.value || d.part)) || "";
    const partNumber = pl.partNumber || (d && d.part) || (pl.device && pl.device !== "*" ? pl.device : "");
    parts.push({ key: pl.ref, ref: pl.ref, side: pl.side, position: pl.pos, ...(value ? { value } : {}), ...(partNumber ? { partNumber } : {}) });
    def.pins.forEach((term, i) => {
      const inShape = transform({ x: 0, y: 0 }, term.rot, term.mirror, term.pos);
      const p = transform(inShape, pl.rot, pl.mirror, pl.pos);
      const radius = padRadius(term.stack);
      const pin = { part: pl.ref, number: term.number, name: term.number, net: "", x: p.x, y: p.y, side: throughOf(term.stack, term.layer) ? "both" : pl.side, ...(radius ? { radius } : {}) };
      pins.push(pin);
      const key = JSON.stringify([pl.ref, term.number]);
      (byNode.get(key) || byNode.set(key, []).get(key)).push(pin);
      void i;
    });
  }
  if (!pins.length) fail("no pins.");

  let active, disconnected = false, dangling = 0;
  for (const r of sec.get("SIGNALS") || []) {
    if (r.t[0] === "SIGNAL") { disconnected = r.t.length === 1 || r.t[1] === ""; active = disconnected ? undefined : r.t[1]; }
    else if (r.t[0] === "NODE") {
      if (r.t.length < 3) fail("NODE needs a component and pin.", r.line);
      if (!active && !disconnected) fail("NODE before SIGNAL.", r.line);
      const group = byNode.get(JSON.stringify([r.t[1], r.t[2]]));
      if (!group) { dangling++; continue; }
      if (disconnected) continue;
      for (const pin of group) {
        if (pin.net && pin.net !== active) fail(`pin ${r.t[1]}.${r.t[2]} is in two signals.`, r.line);
        pin.net = active;
      }
    }
  }
  if (dangling) warnings.push(`${dangling} signal nodes name pins that do not exist and were ignored.`);

  const paths = [];
  for (const r of sec.get("BOARD") || []) if (GEOM.has(r.t[0])) paths.push(geometry(r, s));
  const { loops, open } = stitch(paths, 1e-5);
  if (paths.length && !loops.length) warnings.push("The $BOARD outline does not form a closed contour; no outline is shown.");
  else if (open) warnings.push(`${open} open outline chains were ignored.`);
  warnings.push("GenCAD pad shapes are reduced to a radius from the pad's bounding box; component bodies are not drawn.");

  return buildBoard({ format: "GenCAD 1.4", unitsToMm: 1, parts, pins, outlines: loops, warnings });
}

module.exports = { id: "gencad", name: "GenCAD 1.4", parse };
