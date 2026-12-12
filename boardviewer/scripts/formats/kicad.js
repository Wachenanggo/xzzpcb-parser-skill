/* formats/kicad.js
 * KiCad PCB (.kicad_pcb) reader, KiCad 5 through 9 S-expression files.
 * Format reference: KiCad's public S-expression PCB specification
 * (https://dev-docs.kicad.org/en/file-formats/sexpr-pcb/); structure follows
 * TRACE Boardviewer's kicad.ts (MIT). Units are mm; KiCad Y points down, so Y is
 * flipped to the skill's Y-up model.
 *
 * Reads: footprints (ref, side, position), pads (position, size, net, side),
 * nets, and Edge.Cuts graphics stitched into outline loops.
 * Not read: tracks, vias, zones, text. Footprint-local Edge.Cuts are disclosed.
 *
 * Coverage note: checked on synthetic files only, not yet on a real design.
 */
"use strict";

const { buildBoard } = require("./model.js");

const MAX_DEPTH = 128;
const CLOSURE_MM = 0.01;
const KEPT = new Set(["layers", "footprint", "module", "net", "gr_line", "gr_rect", "gr_poly", "gr_arc", "gr_circle", "gr_curve"]);

/** S-expression reader. Lists become arrays; atoms and quoted strings become strings. */
function readTree(text) {
  const stack = [];
  let root = null;
  const n = text.length;
  for (let i = 0; i < n;) {
    const c = text[i];
    if (c === " " || c === "\t" || c === "\r" || c === "\n") { i++; continue; }
    if (c === ";") { while (i < n && text[i] !== "\n") i++; continue; }
    if (c === "(") {
      if (stack.length >= MAX_DEPTH) throw new Error("KiCad: nesting exceeds the import limit.");
      const node = [];
      if (stack.length) stack[stack.length - 1].push(node); else if (root) throw new Error("KiCad: more than one root list.");
      else root = node;
      stack.push(node); i++; continue;
    }
    if (c === ")") {
      if (!stack.length) throw new Error("KiCad: unmatched closing parenthesis.");
      stack.pop(); i++; continue;
    }
    if (!stack.length) throw new Error("KiCad: content outside the root list.");
    if (c === '"') {
      let j = i + 1, s = "";
      while (j < n && text[j] !== '"') {
        if (text[j] === "\\" && j + 1 < n) { j++; s += text[j] === "n" ? "\n" : text[j] === "t" ? "\t" : text[j]; } else s += text[j];
        j++;
      }
      if (j >= n) throw new Error("KiCad: unterminated quoted string.");
      stack[stack.length - 1].push(s); i = j + 1; continue;
    }
    let j = i;
    while (j < n && !" \t\r\n()".includes(text[j])) j++;
    stack[stack.length - 1].push(text.slice(i, j)); i = j;
  }
  if (stack.length || !root) throw new Error("KiCad: malformed document (unbalanced parentheses).");
  if (root[0] !== "kicad_pcb") throw new Error("KiCad: root element is not kicad_pcb.");
  return root;
}

const kids = (node, key) => node.filter((x) => Array.isArray(x) && x[0] === key);
const kid = (node, key) => kids(node, key)[0];
const atom = (node, i = 1, d = "") => (node && typeof node[i] === "string" ? node[i] : d);
const num = (s, what) => {
  const v = typeof s === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) ? Number(s) : NaN;
  if (!Number.isFinite(v) || Math.abs(v) > 1e5) throw new Error(`KiCad: invalid ${what} "${String(s).slice(0, 40)}".`);
  return v;
};
const xy = (node) => ({ x: num(atom(node, 1), "X"), y: num(atom(node, 2), "Y") });

// Source Y points down and positive angles run counter-clockwise on screen.
function rotate(p, origin, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: origin.x + p.x * c + p.y * s, y: origin.y - p.x * s + p.y * c };
}
const flipY = (p) => ({ x: p.x, y: -p.y });

function arcPoints(center, r, start, sweep) {
  const steps = Math.max(2, Math.min(512, Math.ceil(Math.abs(sweep) / (Math.PI / 32))));
  return Array.from({ length: steps + 1 }, (_, i) => ({ x: center.x + r * Math.cos(start + (sweep * i) / steps), y: center.y + r * Math.sin(start + (sweep * i) / steps) }));
}

function graphic(node) {
  const type = String(node[0]).replace(/^(?:gr|fp)_/, "");
  if (type === "line") return [xy(kid(node, "start")), xy(kid(node, "end"))];
  if (type === "rect") {
    const a = xy(kid(node, "start")), b = xy(kid(node, "end"));
    return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
  }
  if (type === "poly") {
    const pts = kids(kid(node, "pts") || [], "xy").map(xy);
    return pts.length ? [...pts, pts[0]] : [];
  }
  if (type === "circle") {
    const c = xy(kid(node, "center")), e = xy(kid(node, "end"));
    return arcPoints(c, Math.hypot(e.x - c.x, e.y - c.y), 0, 2 * Math.PI);
  }
  if (type === "arc") {
    const start = xy(kid(node, "start")), end = xy(kid(node, "end")), midNode = kid(node, "mid");
    if (!midNode) { // KiCad 4/5: start is the centre, end is the first point
      const sweep = (-num(atom(kid(node, "angle")), "arc angle") * Math.PI) / 180;
      return arcPoints(start, Math.hypot(end.x - start.x, end.y - start.y), Math.atan2(end.y - start.y, end.x - start.x), sweep);
    }
    const mid = xy(midNode);
    const d = 2 * (start.x * (mid.y - end.y) + mid.x * (end.y - start.y) + end.x * (start.y - mid.y));
    if (Math.abs(d) < 1e-12) return [start, mid, end];
    const aa = start.x ** 2 + start.y ** 2, bb = mid.x ** 2 + mid.y ** 2, cc = end.x ** 2 + end.y ** 2;
    const center = { x: (aa * (mid.y - end.y) + bb * (end.y - start.y) + cc * (start.y - mid.y)) / d, y: (aa * (end.x - mid.x) + bb * (start.x - end.x) + cc * (mid.x - start.x)) / d };
    const r = Math.hypot(start.x - center.x, start.y - center.y);
    if (!(r <= 1e6)) return [start, mid, end];
    const from = Math.atan2(start.y - center.y, start.x - center.x), to = Math.atan2(end.y - center.y, end.x - center.x), m = Math.atan2(mid.y - center.y, mid.x - center.x);
    const pos = (v) => (v + 2 * Math.PI) % (2 * Math.PI);
    let sweep = pos(to - from);
    if (pos(m - from) > sweep + 1e-8) sweep -= 2 * Math.PI;
    return arcPoints(center, r, from, sweep);
  }
  if (type === "curve") {
    const c = kids(kid(node, "pts") || [], "xy").map(xy);
    if (c.length !== 4) throw new Error("KiCad: a Bezier curve needs exactly four control points.");
    return Array.from({ length: 33 }, (_, i) => {
      const t = i / 32, u = 1 - t, a = u * u * u, b = 3 * u * u * t, cc = 3 * u * t * t, d = t * t * t;
      return { x: a * c[0].x + b * c[1].x + cc * c[2].x + d * c[3].x, y: a * c[0].y + b * c[1].y + cc * c[2].y + d * c[3].y };
    });
  }
  return [];
}

/** Join segments whose end points agree within `tol` into closed loops; open chains are counted and dropped. */
function stitch(paths, tol) {
  const segs = [];
  for (const path of paths) for (let i = 1; i < path.length; i++) segs.push([path[i - 1], path[i]]);
  const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
  const used = new Array(segs.length).fill(false);
  const loops = [];
  let open = 0;
  for (let s = 0; s < segs.length; s++) {
    if (used[s]) continue;
    used[s] = true;
    const chain = [segs[s][0], segs[s][1]];
    for (let grew = true; grew;) {
      grew = false;
      if (chain.length > 3 && close(chain[0], chain[chain.length - 1])) break;
      const tail = chain[chain.length - 1];
      for (let k = 0; k < segs.length; k++) {
        if (used[k]) continue;
        if (close(segs[k][0], tail)) { chain.push(segs[k][1]); used[k] = true; grew = true; break; }
        if (close(segs[k][1], tail)) { chain.push(segs[k][0]); used[k] = true; grew = true; break; }
      }
    }
    if (chain.length > 3 && close(chain[0], chain[chain.length - 1])) loops.push(chain.slice(0, -1));
    else open++;
  }
  return { loops, open };
}

function parse(bytes) {
  let off = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) off = 3;
  const text = Buffer.from(bytes.buffer, bytes.byteOffset + off, bytes.byteLength - off).toString("utf8");
  if (!/^\s*(?:;[^\n]*\n\s*)*\(kicad_pcb(?:\s|\))/.test(text)) return null;
  const root = readTree(text);

  // Copper layer roles come from the layer table, since KiCad 5 designs may rename layers.
  const roles = new Map();
  const table = kid(root, "layers");
  if (table) {
    const typed = table.slice(1).filter(Array.isArray).map((e) => ({ n: Number(e[0]), name: e[1], type: e[2] }))
      .filter((l) => ["signal", "power", "mixed", "jumper"].includes(l.type));
    const first = typed.some((l) => l.n === 31), backNo = first ? 31 : 2;
    for (const l of typed.filter((l) => (first ? l.n <= 31 : l.n <= 62 && l.n % 2 === 0))) roles.set(l.name, l.n === 0 ? "front" : l.n === backNo ? "back" : "inner");
  }
  const role = (name) => (name === "*.Cu" || name === "F&B.Cu" ? "all" : roles.get(name) || (name === "F.Cu" ? "front" : name === "B.Cu" ? "back" : /^In\d+\.Cu$/.test(name || "") ? "inner" : undefined));

  const netNames = new Map();
  for (const n of kids(root, "net")) netNames.set(atom(n, 1), atom(n, 2));
  const resolveNet = (node) => {
    if (!node) return "";
    const id = atom(node, 1), inline = atom(node, 2);
    if (inline) return inline; // KiCad 5-7: (net id "name")
    if (/^\d+$/.test(id)) return netNames.get(id) || ""; // id only: look it up
    return id; // KiCad 8+: (net "name")
  };

  const parts = [], pins = [], warnings = [], edgePaths = [];
  let footprintEdge = false, approximated = 0;
  const footprints = root.filter((x) => Array.isArray(x) && (x[0] === "footprint" || x[0] === "module"));
  footprints.forEach((fp, index) => {
    const at = kid(fp, "at");
    const pos = at ? xy(at) : { x: 0, y: 0 };
    const rot = at ? num(atom(at, 3, "0"), "footprint rotation") : 0;
    const r = role(atom(kid(fp, "layer")));
    if (r !== "front" && r !== "back") throw new Error(`KiCad: footprint has unsupported layer "${atom(kid(fp, "layer")).slice(0, 40)}".`);
    const prop = (name) => atom(kids(fp, "property").find((p) => atom(p).toLowerCase() === name), 2);
    const text = (name) => atom(kids(fp, "fp_text").find((t) => atom(t) === name), 2);
    const ref = prop("reference") || text("reference") || `FP${index + 1}`;
    if (fp.some((x) => Array.isArray(x) && /^fp_/.test(x[0]) && atom(kid(x, "layer")) === "Edge.Cuts")) footprintEdge = true;
    const key = String(index);
    parts.push({ key, ref, side: r === "back" ? "bottom" : "top", position: flipY(pos) });
    const taken = new Set(kids(fp, "pad").map((p) => atom(p)));
    let spare = 0;
    for (const pad of kids(fp, "pad")) {
      const size = kid(pad, "size");
      const w = num(atom(size, 1), "pad width"), h = num(atom(size, 2), "pad height");
      if (!(w > 0 && h > 0)) throw new Error("KiCad: pad has non-positive dimensions.");
      const layers = (kid(pad, "layers") || []).slice(1).map(role);
      const front = layers.includes("front"), back = layers.includes("back"), all = layers.includes("all") || (front && back);
      if (!all && !front && !back) continue; // mask/paste-only objects are not electrical pads
      const local = kid(pad, "at") ? xy(kid(pad, "at")) : { x: 0, y: 0 };
      const at2 = flipY(rotate(local, pos, rot));
      const shape = atom(pad, 3);
      if (!(shape === "circle" && Math.abs(w - h) < 1e-9) && shape !== "rect") approximated++;
      let number = atom(pad, 1), generated = false;
      if (number === "") { do number = `~${++spare}`; while (taken.has(number)); taken.add(number); generated = true; }
      const net = resolveNet(kid(pad, "net"));
      pins.push({ part: key, number, name: atom(kid(pad, "pinfunction")) || number, net, side: all ? "both" : back ? "bottom" : "top", x: at2.x, y: at2.y, radius: Math.min(w, h) / 2, ...(generated ? { numberGenerated: true } : {}) });
    }
  });

  // KiCad 6+ writes one single-pad placeholder net per unconnected pad.
  const members = new Map();
  for (const p of pins) if (p.net) members.set(p.net, (members.get(p.net) || 0) + 1);
  let placeholders = 0;
  for (const p of pins) if (p.net && /^unconnected-\(.+\)(?:_\d+)?$/.test(p.net) && members.get(p.net) === 1) { p.net = ""; placeholders++; }
  if (placeholders) warnings.push(`${placeholders} KiCad "unconnected-(…)" single-pad placeholder nets were treated as no-connects.`);

  for (const el of root) {
    if (Array.isArray(el) && /^gr_(line|rect|poly|arc|circle|curve)$/.test(el[0]) && atom(kid(el, "layer")) === "Edge.Cuts") edgePaths.push(graphic(el));
  }
  const { loops, open } = stitch(edgePaths, CLOSURE_MM);
  if (edgePaths.length && !loops.length) warnings.push("KiCad Edge.Cuts graphics do not form a closed contour; no outline is shown.");
  else if (open) warnings.push(`${open} open Edge.Cuts chain${open === 1 ? "" : "s"} (spurs or gaps) were ignored.`);
  if (footprintEdge) warnings.push("Footprint-local Edge.Cuts graphics (slots, cutouts) are not placed on the board outline.");
  if (approximated) warnings.push(`${approximated} pads with non-round, non-rectangular shapes are shown as round approximations.`);
  if (!parts.length) throw new Error("KiCad: no footprints were found.");

  return buildBoard({ format: "KiCad PCB", unitsToMm: 1, parts, pins, outlines: loops.map((l) => l.map(flipY)), warnings });
}

module.exports = { id: "kicad", name: "KiCad PCB", parse, stitch };
