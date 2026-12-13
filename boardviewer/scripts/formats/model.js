/* formats/model.js
 * The skill's normalized board model and its assembler.
 *
 * Every format adapter produces the same shape so the rest of the skill (board
 * map, net tracing, diode comparison) is format-agnostic. The shape mirrors the
 * one TRACE Boardviewer uses internally (components / pins / nets / outline /
 * bounds, coordinates in millimetres, side top|bottom|both), so a board parsed
 * here lines up with how TRACE presents the same board.
 *
 * Board = {
 *   name, format, units: "mm",
 *   components: [{ ref, value?, partNumber?, side, position:{x,y}|null, pinIds:[string], bounds }],
 *   pins:       [{ id, componentRef, number, name, net, side, x, y,
 *                  radius?, diode?, voltage? }],
 *   nets:       [{ name, pinIds:[string] }],   // sorted by name, '' excluded
 *   outline:    [{x,y}],                       // largest closed loop
 *   cutouts:    number,                        // other closed loops
 *   bounds:     { minX, minY, maxX, maxY },
 *   warnings:   [string]
 * }
 */
"use strict";

function boundsOf(points) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!points.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}

// Shoelace absolute area, for picking the largest loop as the board outline.
function loopArea(loop) {
  let a = 0;
  for (let i = 0, n = loop.length; i < n; i++) {
    const p = loop[i], q = loop[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

/**
 * Assemble a normalized Board from an adapter's raw tables.
 * raw = {
 *   format, name?, unitsToMm?,            // scale applied to every coordinate
 *   parts: [{ key?, ref, side?, position?:{x,y} }],
 *   pins:  [{ part(=key), number, name, net, side?, x, y,
 *             radius?, diode?, voltage?, numberGenerated? }],
 *   outlines: [ [{x,y}, ...], ... ],      // zero or more closed loops
 *   warnings: [string]
 * }
 */
function buildBoard(raw) {
  const s = raw.unitsToMm == null ? 1 : raw.unitsToMm;
  const components = [];
  const pins = [];
  const nets = new Map();
  const partByKey = new Map();

  (raw.parts || []).forEach((p, i) => {
    const comp = {
      ref: p.ref,
      ...(p.value ? { value: p.value } : {}),
      ...(p.partNumber ? { partNumber: p.partNumber } : {}),
      side: p.side || "both",
      position: p.position ? { x: p.position.x * s, y: p.position.y * s } : null,
      pinIds: [],
      bounds: null,
    };
    partByKey.set(p.key != null ? p.key : (p.ref != null ? p.ref : i), comp);
    components.push(comp);
  });

  (raw.pins || []).forEach((pin, i) => {
    const comp = partByKey.get(pin.part);
    const id = String(i);
    const rec = {
      id,
      componentRef: comp ? comp.ref : null,
      number: pin.number,
      name: pin.name,
      net: pin.net || "",
      side: pin.side || (comp ? comp.side : "both"),
      x: pin.x * s,
      y: pin.y * s,
    };
    if (pin.radius !== undefined && pin.radius !== null) rec.radius = pin.radius * s;
    if (pin.diode !== undefined && pin.diode !== null && pin.diode !== "") rec.diode = pin.diode;
    if (pin.voltage !== undefined && pin.voltage !== null && pin.voltage !== "") rec.voltage = pin.voltage;
    if (pin.numberGenerated) rec.numberGenerated = true;
    pins.push(rec);
    if (comp) comp.pinIds.push(id);
    if (rec.net) {
      if (!nets.has(rec.net)) nets.set(rec.net, []);
      nets.get(rec.net).push(id);
    }
  });

  for (const comp of components) {
    if (comp.pinIds.length) {
      comp.bounds = boundsOf(comp.pinIds.map((id) => pins[Number(id)]));
    } else if (comp.position) {
      comp.bounds = { minX: comp.position.x, minY: comp.position.y, maxX: comp.position.x, maxY: comp.position.y };
    }
  }

  const loops = (raw.outlines || [])
    .filter((loop) => loop && loop.length >= 3)
    .map((loop) => loop.map((p) => ({ x: p.x * s, y: p.y * s })));
  let outline = [];
  if (loops.length) outline = loops.reduce((a, b) => (loopArea(b) > loopArea(a) ? b : a));

  const traces = (raw.traces || []).map(t => ({ layer: t.layer, net: t.net || "", x1: t.x1 * s, y1: t.y1 * s, x2: t.x2 * s, y2: t.y2 * s, width: t.width != null ? Math.abs(t.width * s) : undefined }));
  const bounds = boundsOf(pins.concat(outline, traces.flatMap(t => [{x:t.x1,y:t.y1},{x:t.x2,y:t.y2}])));
  const netArr = [...nets.entries()]
    .map(([name, pinIds]) => ({ name, pinIds }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  return {
    name: raw.name || "",
    format: raw.format,
    units: "mm",
    components,
    pins,
    nets: netArr,
    outline,
    traces,
    cutouts: loops.length > 1 ? loops.length - 1 : 0,
    bounds,
    warnings: raw.warnings || [],
  };
}

module.exports = { buildBoard, boundsOf, loopArea };
