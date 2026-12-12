/* formats/eagle.js
 * EAGLE board XML (.brd saved as XML, EAGLE 6+/Fusion Electronics). Reference:
 * the EAGLE XML DTD and Autodesk's ECAD object reference; structure follows
 * TRACE Boardviewer's eagle.ts (MIT). Units are mm, Y up, angles counter-clockwise.
 *
 * Reads: package pads (smd and through-hole), placed elements (side from the
 * mirror flag, rotation), signals -> nets, Dimension layer 20 wires and circles
 * stitched into outline loops. Not read: copper, vias, text.
 * No XML library is needed: a small tokenizer is built in, and entities are
 * limited to the five predefined ones (DOCTYPE entities are refused).
 *
 * Coverage note: checked on synthetic files only, not yet on a real design.
 */
"use strict";

const { buildBoard } = require("./model.js");
const { stitch } = require("./kicad.js");

const ENT = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]+);/g, (m, b) => {
  if (b[0] !== "#") return ENT[b] !== undefined ? ENT[b] : m;
  const c = b[1] === "x" ? parseInt(b.slice(2), 16) : parseInt(b.slice(1), 10);
  return c >= 0 && c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) ? String.fromCodePoint(c) : m;
});

/** Minimal well-formedness-checking XML reader: { tag, a: attrs, kids: [] }. */
function readXml(text) {
  const root = { tag: "#doc", a: {}, kids: [] };
  const stack = [root];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const lt = text.indexOf("<", i);
    if (lt < 0) break;
    if (text.startsWith("<?", lt)) { const e = text.indexOf("?>", lt); if (e < 0) throw new Error("EAGLE: unterminated processing instruction."); i = e + 2; continue; }
    if (text.startsWith("<!--", lt)) { const e = text.indexOf("-->", lt); if (e < 0) throw new Error("EAGLE: unterminated comment."); i = e + 3; continue; }
    if (text.startsWith("<![CDATA[", lt)) { const e = text.indexOf("]]>", lt); if (e < 0) throw new Error("EAGLE: unterminated CDATA."); i = e + 3; continue; }
    if (text.startsWith("<!", lt)) { // DOCTYPE
      let depth = 0, j = lt + 2;
      for (; j < n; j++) { const c = text[j]; if (c === "[") depth++; else if (c === "]") depth--; else if (c === ">" && depth <= 0) break; }
      if (j >= n) throw new Error("EAGLE: unterminated DOCTYPE.");
      if (text.slice(lt, j).includes("<!ENTITY")) throw new Error("EAGLE: XML entity declarations are not supported.");
      i = j + 1; continue;
    }
    if (text[lt + 1] === "/") {
      const e = text.indexOf(">", lt);
      const name = text.slice(lt + 2, e).trim();
      const top = stack.pop();
      if (stack.length === 0 || top.tag !== name) throw new Error(`EAGLE: mismatched closing tag </${name}>.`);
      i = e + 1; continue;
    }
    // start tag
    let j = lt + 1, quote = "";
    for (; j < n; j++) { const c = text[j]; if (quote) { if (c === quote) quote = ""; } else if (c === '"' || c === "'") quote = c; else if (c === ">") break; }
    if (j >= n) throw new Error("EAGLE: unterminated tag.");
    let body = text.slice(lt + 1, j);
    const selfClose = body.endsWith("/");
    if (selfClose) body = body.slice(0, -1);
    const m = /^([A-Za-z_][\w.:-]*)/.exec(body);
    if (!m) throw new Error("EAGLE: malformed tag.");
    const a = {};
    const re = /([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let am;
    while ((am = re.exec(body.slice(m[1].length)))) a[am[1]] = decode(am[3] !== undefined ? am[3] : am[4]);
    const node = { tag: m[1], a, kids: [] };
    stack[stack.length - 1].kids.push(node);
    if (!selfClose) { if (stack.length > 64) throw new Error("EAGLE: XML nesting exceeds the import limit."); stack.push(node); }
    i = j + 1;
  }
  if (stack.length !== 1) throw new Error("EAGLE: XML is malformed (unclosed tags).");
  return root;
}

const kids = (node, tag) => (node ? node.kids.filter((k) => k.tag === tag) : []);
const kid = (node, tag) => kids(node, tag)[0];
const num = (node, name, ctx) => {
  const s = node.a[name];
  const v = typeof s === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s.trim()) ? Number(s) : NaN;
  if (!Number.isFinite(v)) throw new Error(`EAGLE: ${ctx} has a missing or invalid ${name}.`);
  return v;
};
const numOr = (node, name, ctx, d) => (node.a[name] === undefined ? d : num(node, name, ctx));

/** rot="[S][M]R<angle>": M = mirrored (bottom side). */
function rotation(v, ctx) {
  if (v === undefined) return { mirror: false, degrees: 0 };
  const m = /^(S?M?|MS?)R(-?\d+(?:\.\d+)?)$/.exec(v.trim());
  if (!m) throw new Error(`EAGLE: ${ctx} has an invalid rot "${v.slice(0, 40)}".`);
  return { mirror: m[1].includes("M"), degrees: Number(m[2]) };
}
function place(local, origin, rot) {
  const x = rot.mirror ? -local.x : local.x, y = local.y, a = (rot.degrees * Math.PI) / 180;
  return { x: origin.x + x * Math.cos(a) - y * Math.sin(a), y: origin.y + x * Math.sin(a) + y * Math.cos(a) };
}

/** EAGLE wire curve: spans `curve` degrees from a to b, positive = counter-clockwise. */
function arcPoints(a, b, curve) {
  const chord = Math.hypot(b.x - a.x, b.y - a.y), sweep = (curve * Math.PI) / 180;
  if (!(chord > 0) || Math.abs(sweep) < 1e-9) return [a, b];
  const r = chord / (2 * Math.sin(Math.abs(sweep) / 2)), off = r * Math.cos(sweep / 2) * Math.sign(curve);
  const c = { x: (a.x + b.x) / 2 - ((b.y - a.y) / chord) * off, y: (a.y + b.y) / 2 + ((b.x - a.x) / chord) * off };
  const start = Math.atan2(a.y - c.y, a.x - c.x);
  const steps = Math.max(2, Math.min(512, Math.ceil(Math.abs(sweep) / (Math.PI / 32))));
  const out = [a];
  for (let i = 1; i < steps; i++) out.push({ x: c.x + r * Math.cos(start + (sweep * i) / steps), y: c.y + r * Math.sin(start + (sweep * i) / steps) });
  out.push(b);
  return out;
}

function readPackage(pkg, ctx) {
  const pads = new Map();
  for (const smd of kids(pkg, "smd")) {
    const name = smd.a.name;
    if (!name) throw new Error(`EAGLE: ${ctx} has an smd without a name.`);
    const layer = smd.a.layer;
    if (layer !== "1" && layer !== "16") throw new Error(`EAGLE: ${ctx} smd ${name} is on layer ${layer}; only Top (1) and Bottom (16) are supported.`);
    const w = num(smd, "dx", `smd ${name}`), h = num(smd, "dy", `smd ${name}`);
    if (w <= 0 || h <= 0) throw new Error(`EAGLE: ${ctx} smd ${name} has non-positive dimensions.`);
    if (pads.has(name)) throw new Error(`EAGLE: ${ctx} declares pad "${name}" twice.`);
    pads.set(name, { name, x: num(smd, "x", `smd ${name}`), y: num(smd, "y", `smd ${name}`), radius: Math.min(w, h) / 2, through: false, layer, approx: numOr(smd, "roundness", `smd ${name}`, 0) > 0 && !(numOr(smd, "roundness", "", 0) >= 100 && w === h) });
  }
  for (const pad of kids(pkg, "pad")) {
    const name = pad.a.name;
    if (!name) throw new Error(`EAGLE: ${ctx} has a pad without a name.`);
    if (num(pad, "drill", `pad ${name}`) <= 0) throw new Error(`EAGLE: ${ctx} pad ${name} has an invalid drill.`);
    if (pads.has(name)) throw new Error(`EAGLE: ${ctx} declares pad "${name}" twice.`);
    const d = numOr(pad, "diameter", `pad ${name}`, 0);
    pads.set(name, { name, x: num(pad, "x", `pad ${name}`), y: num(pad, "y", `pad ${name}`), radius: d > 0 ? d / 2 : undefined, through: true, layer: "both", approx: (pad.a.shape || "round") !== "round" && pad.a.shape !== "square" });
  }
  return pads;
}

function parse(bytes) {
  let off = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) off = 3;
  const text = Buffer.from(bytes.buffer, bytes.byteOffset + off, bytes.byteLength - off).toString("utf8");
  if (!/<eagle[\s>]/.test(text.slice(0, 4096)) && !/<eagle[\s>]/.test(text)) return null;
  const doc = readXml(text);
  const eagle = kid(doc, "eagle");
  if (!eagle) return null;
  const drawing = kid(eagle, "drawing");
  if (!drawing) throw new Error("EAGLE: document has no <drawing>.");
  if (kid(drawing, "schematic")) return null;
  if (kid(drawing, "library")) throw new Error("EAGLE: this is a library (packages only), not a board.");
  const board = kid(drawing, "board");
  if (!board) throw new Error("EAGLE: drawing has no <board>.");

  const packages = new Map();
  for (const lib of kids(kid(board, "libraries"), "library")) {
    for (const pkg of kids(kid(lib, "packages"), "package")) {
      packages.set(`${lib.a.name}\u0000${pkg.a.name}`, readPackage(pkg, `package ${lib.a.name}/${pkg.a.name}`));
    }
  }

  const parts = [], pins = [], placed = new Map(), warnings = [];
  let approximated = 0;
  const seen = new Set();
  for (const el of kids(kid(board, "elements"), "element")) {
    const name = el.a.name;
    if (!name) throw new Error("EAGLE: element has no name.");
    if (seen.has(name)) throw new Error(`EAGLE: element "${name}" is declared twice.`);
    seen.add(name);
    const pkg = packages.get(`${el.a.library}\u0000${el.a.package}`);
    if (!pkg) throw new Error(`EAGLE: element ${name} uses package "${el.a.package}" that library "${el.a.library}" does not define.`);
    const origin = { x: num(el, "x", `element ${name}`), y: num(el, "y", `element ${name}`) };
    const rot = rotation(el.a.rot, `element ${name}`);
    parts.push({ key: name, ref: name, side: rot.mirror ? "bottom" : "top", position: origin });
    const map = new Map();
    for (const pad of pkg.values()) {
      const p = place(pad, origin, rot);
      const side = pad.through ? "both" : (pad.layer === "1") !== rot.mirror ? "top" : "bottom";
      if (pad.approx) approximated++;
      const pin = { part: name, number: pad.name, name: pad.name, net: "", x: p.x, y: p.y, side, ...(pad.radius !== undefined ? { radius: pad.radius } : {}) };
      pins.push(pin); map.set(pad.name, pin);
    }
    placed.set(name, map);
  }
  for (const sig of kids(kid(board, "signals"), "signal")) {
    const net = sig.a.name;
    if (!net) throw new Error("EAGLE: a signal has no name.");
    for (const ref of kids(sig, "contactref")) {
      const pin = placed.get(ref.a.element) && placed.get(ref.a.element).get(ref.a.pad);
      if (!pin) throw new Error(`EAGLE: signal "${net}" references unknown pad ${ref.a.element}.${ref.a.pad}.`);
      if (pin.net && pin.net !== net) throw new Error(`EAGLE: pad ${ref.a.element}.${ref.a.pad} is in signals "${pin.net}" and "${net}".`);
      pin.net = net;
    }
  }

  const paths = [];
  let arcs = 0;
  for (const w of kids(kid(board, "plain"), "wire").filter((x) => x.a.layer === "20")) { // layer 20 = Dimension
    const a = { x: num(w, "x1", "dimension wire"), y: num(w, "y1", "dimension wire") }, b = { x: num(w, "x2", "dimension wire"), y: num(w, "y2", "dimension wire") };
    const curve = numOr(w, "curve", "dimension wire", 0);
    if (Math.abs(curve) >= 360) throw new Error("EAGLE: a wire curve must be between -360 and 360 degrees.");
    const path = arcPoints(a, b, curve);
    if (path.length > 2) arcs++;
    paths.push(path);
  }
  for (const c of kids(kid(board, "plain"), "circle").filter((x) => x.a.layer === "20")) {
    const cx = num(c, "x", "dimension circle"), cy = num(c, "y", "dimension circle"), r = num(c, "radius", "dimension circle");
    const path = Array.from({ length: 65 }, (_, k) => ({ x: cx + r * Math.cos((2 * Math.PI * (k % 64)) / 64), y: cy + r * Math.sin((2 * Math.PI * (k % 64)) / 64) }));
    arcs++; paths.push(path);
  }
  const { loops, open } = stitch(paths, 1e-3);
  if (paths.length && !loops.length) warnings.push("EAGLE Dimension (layer 20) wires do not form a closed contour; no outline is shown.");
  else if (open) warnings.push(`${open} open EAGLE Dimension chain${open === 1 ? "" : "s"} were ignored.`);
  if (arcs && loops.length) warnings.push(`${arcs} EAGLE outline arcs/circles were approximated by straight segments.`);
  if (approximated) warnings.push(`${approximated} pads with rounded or special shapes are shown as simple approximations.`);
  if (!parts.length) throw new Error("EAGLE: no elements were found on the board.");

  return buildBoard({ format: "EAGLE board (XML)", unitsToMm: 1, parts, pins, outlines: loops, warnings });
}

module.exports = { id: "eagle", name: "EAGLE board (XML)", parse, readXml };
