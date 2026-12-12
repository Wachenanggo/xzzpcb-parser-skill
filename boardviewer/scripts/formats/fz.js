/* formats/fz.js
 * FZ (ASUS) and CAE (ASRock) boardviews: an RC6-feedback encrypted container
 * holding two zlib streams (content and part descriptions). The content is a
 * Cadence Allegro style extract: "A!" lines open a block (REFDES parts,
 * NET_NAME pins, TESTVIA test points) and "S!" rows carry "!"-delimited fields.
 * Based on OpenBoardView FZFile.cpp / CAEFile.cpp (MIT, Copyright (c) 2016
 * Chloridite and OpenBoardView contributors) and TRACE Boardviewer's fz.ts (MIT).
 *
 * The two default keys below are published format data (FZ: cryptonek/illegal-
 * numbers FZkey.md; CAE: OpenBoardView issue 162), as used by TRACE. They only
 * decode vendor board files; they protect nothing. Boards encrypted with another
 * key are reported as needing that key.
 *
 * Coordinates are thou (0.001 in) unless a UNIT:millimeters line is present.
 * Coverage note: tested on synthetic containers, not yet on a real vendor file.
 */
"use strict";

const zlib = require("zlib");
const { buildBoard } = require("./model.js");

const MIL = 0.0254;
const MIN_ZLIB = 6;
const BLOCKS = { REFDES: 1, NET_NAME: 2, TESTVIA: 3 };
const UNCONNECTED = /^UNCONNECTED\d*$/i;

const FZ_DEFAULT_KEY = [
  0x25d8d248, 0xe1502405, 0x56b5d486, 0x69213fe0,
  0xa22490ec, 0x01fdd9fa, 0x0681955f, 0x0fac202d,
  0xdac9eeb4, 0xf6024aba, 0xcd8b4cc6, 0x9f307c8e,
  0x4ab8fad7, 0x232f967d, 0x5e8666a3, 0xde966d4b,
  0xc64bfb1c, 0xea7fb092, 0x1a751a7e, 0x37e8f0bc,
  0x3359c8f3, 0x969ac22b, 0x610f5804, 0xd99d10e6,
  0xc58d54d6, 0x1f9aea8b, 0x8e388c1a, 0xe4f7d2ed,
  0x3e5da1f6, 0xedfe818a, 0x7252b016, 0xb503a170,
  0xc4128fb6, 0x2c93ceeb, 0x53539a6e, 0xdacf7668,
  0x3ab78e52, 0x8ee9d815, 0x7043f799, 0xc6a05dcf,
  0x727f1da2, 0x0dfd983b, 0x78c53872, 0x00945692,
];
const CAE_DEFAULT_KEY = [
  0x477fa6a2, 0xfb9b5e2b, 0x77bcac57, 0x2d7cef8c,
  0x69825182, 0xfa231194, 0x96ee6d48, 0x520a9b74,
  0x0619cb60, 0x95918dfb, 0x1c829771, 0x03f6655c,
  0xbba3b302, 0xf3cbcc66, 0xb42e9ac7, 0x417b37dd,
  0x34854b8c, 0xf95a9547, 0x7950401e, 0xc3271f83,
  0x0e7c9a6e, 0xcfa7f799, 0x616d9d05, 0x200ac08f,
  0x7cdb242f, 0x30d3bc5e, 0x2983cc29, 0x9da249c9,
  0x7509f015, 0x6632580e, 0x83247f04, 0x6525ed71,
  0x02fa242a, 0x47b12928, 0x7ed51b5d, 0xf69cd51b,
  0x66f24c77, 0x042856b9, 0x00e37970, 0x88b6624d,
  0x6826cd76, 0xd2a4c9fe, 0x2eff487a, 0x09648fae,
];

const rotl = (v, s) => ((v << (s & 31)) | (v >>> (32 - (s & 31)))) >>> 0;
const words = new Uint32Array(4);
function rc6Rounds(a, b, c, d, key) {
  b = (b + key[0]) >>> 0; d = (d + key[1]) >>> 0;
  for (let r = 1; r <= 20; r++) {
    const t = rotl(Math.imul(b, (Math.imul(2, b) + 1) >>> 0), 5);
    const u = rotl(Math.imul(d, (Math.imul(2, d) + 1) >>> 0), 5);
    a = (rotl(a ^ t, u) + key[r * 2]) >>> 0;
    c = (rotl(c ^ u, t) + key[r * 2 + 1]) >>> 0;
    const pa = a; a = b; b = c; c = d; d = pa;
  }
  words[0] = (a + key[42]) >>> 0; words[1] = b; words[2] = (c + key[43]) >>> 0; words[3] = d;
}
/** RC6-20 byte-feedback stream mode: one block is computed per input byte (the vendor's mode). */
function rc6Feedback(data, key, encrypt = false) {
  const out = new Uint8Array(data.length);
  const fb = new Uint8Array(16);
  const view = new DataView(fb.buffer);
  for (let i = 0; i < data.length; i++) {
    rc6Rounds(view.getUint32(0, true), view.getUint32(4, true), view.getUint32(8, true), view.getUint32(12, true), key);
    out[i] = data[i] ^ (words[0] & 255);
    fb.copyWithin(0, 1);
    fb[15] = encrypt ? out[i] : data[i];
  }
  return out;
}

const zlibHeaderAt = (d, o) => o + MIN_ZLIB <= d.length && (d[o] & 15) === 8 && d[o] >>> 4 <= 7 && ((d[o] << 8) | d[o + 1]) % 31 === 0 && !(d[o + 1] & 32);
const hasZlibHeader = (d) => zlibHeaderAt(d, 4);
const hasWrappedHeader = (d) => d.length >= 4 && d[0] === 0x0d && d[1] === 0x0f && d[2] === 0x3e && d[3] === 3;
const u32 = (d, o) => new DataView(d.buffer, d.byteOffset, d.byteLength).getUint32(o, true);
const inflate = (d, max = 64 * 1024 * 1024) => {
  try { return new Uint8Array(zlib.inflateSync(d, { maxOutputLength: max })); }
  catch (e) { throw new Error(`FZ/CAE: a compressed stream is damaged (${String(e.message).slice(0, 80)}).`); }
};

function unwrap(data) {
  if (!hasWrappedHeader(data)) return data;
  if (data.length < 8 + MIN_ZLIB || !zlibHeaderAt(data, 8)) throw new Error("FZ/CAE: invalid compressed outer envelope.");
  const size = u32(data, 4);
  const inner = inflate(data.subarray(8), size || undefined);
  if (inner.length !== size || hasWrappedHeader(inner)) throw new Error("FZ/CAE: outer envelope length is inconsistent or nested.");
  return inner;
}

/** Splits the decoded container into its content and description zlib streams, validating the framing exactly. */
function split(data) {
  const size = data.length;
  if (size < 4 + MIN_ZLIB + MIN_ZLIB + 4 || !hasZlibHeader(data)) return undefined;
  const contentLength = u32(data, 0), footer = u32(data, size - 4);
  if (contentLength >= MIN_ZLIB && 4 + contentLength + MIN_ZLIB + 4 <= size) {
    for (const prefixed of [false, true]) {
      const start = 4 + contentLength + (prefixed ? 4 : 0), length = size - 4 - start;
      if (length < MIN_ZLIB) continue;
      if (prefixed && u32(data, 4 + contentLength) !== length) continue;
      if (footer !== length && footer !== length + 8) continue;
      if (!zlibHeaderAt(data, start)) continue;
      return { content: data.subarray(4, 4 + contentLength), description: data.subarray(start, start + length) };
    }
  }
  const descLen = footer - 8, start = size - footer + 4;
  if (descLen >= MIN_ZLIB && start >= 4 + MIN_ZLIB && start + descLen === size - 4 && zlibHeaderAt(data, start)) {
    if (start >= 4 + MIN_ZLIB + 8 && u32(data, start - 8) === start - 4) {
      const descBytes = u32(data, start - 4);
      if (contentLength === 0x20364350 && descBytes === contentLength) return { content: data.subarray(4, start - 8), description: data.subarray(start, size - 4) };
      return { content: data.subarray(4, start - 8), description: data.subarray(start, size - 4), contentBytes: contentLength, descBytes };
    }
    if (contentLength === 0 && start >= 4 + MIN_ZLIB + 4 && u32(data, start - 4) === 0) return { content: data.subarray(4, start - 4), description: data.subarray(start, size - 4) };
    return { content: data.subarray(4, start), description: data.subarray(start, size - 4) };
  }
  return undefined;
}

const text = (b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("utf8").replace(/^﻿/, "");

function parseContent(content, description, format) {
  const dec = (v, what, line) => {
    const t = (v === undefined ? "" : v).trim().replace(",", ".");
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(t)) throw new Error(`${format}: invalid ${what} on line ${line}: ${t.slice(0, 40) || "(empty)"}.`);
    return Number(t);
  };
  const optDec = (v, what, line) => (v === undefined || !v.trim() ? undefined : dec(v, what, line));
  let disconnected = 0;
  const netOf = (v) => { const n = (v || "").trim(); if (!n) return ""; if (UNCONNECTED.test(n)) { disconnected++; return ""; } return n; };
  const parts = new Map(), ordered = [], pins = [];
  let block = 0, scale = MIL, nails = 0, unknownUnit;
  content.split(/\r\n|\n|\r/).forEach((raw, idx) => {
    const line = raw.trim(), no = idx + 1;
    if (!line) return;
    if (line.startsWith("UNIT:")) {
      const u = line.slice(5).trim().toLowerCase();
      if (u === "millimeters") scale = 1; else if (u === "thou" || u === "mil" || u === "mils") scale = MIL; else unknownUnit = unknownUnit || line.slice(0, 40);
      return;
    }
    if (line.startsWith("A!")) { const h = line.slice(2); const hit = Object.entries(BLOCKS).find(([n]) => h.startsWith(n)); block = hit ? hit[1] : -1; return; }
    if (!line.startsWith("S!")) return;
    const f = line.slice(2).split("!").map((x) => x.trimStart());
    if (block === 1) {
      const ref = (f[0] || "").trim();
      if (!ref) throw new Error(`${format}: empty REFDES on line ${no}.`);
      if (parts.has(ref)) throw new Error(`${format}: duplicate REFDES ${ref} on line ${no}.`);
      const part = { key: `r:${ref}`, ref, side: (f[3] || "").trim() === "YES" ? "bottom" : "top" };
      parts.set(ref, part); ordered.push(part);
    } else if (block === 2) {
      const ref = (f[1] || "").trim(), parent = parts.get(ref);
      if (!parent) throw new Error(`${format}: pin on line ${no} references unknown component ${ref || "(empty)"}.`);
      const number = (f[2] || "").trim(), name = (f[3] || "").trim();
      const pinNumber = (number === "" || number === "0") && name ? name : number;
      if (!pinNumber) throw new Error(`${format}: pin without number on line ${no}.`);
      const radius = optDec(f[7], "pin radius", no);
      pins.push({ part: parent.key, number: pinNumber, name: name || pinNumber, net: netOf(f[0]), side: parent.side, x: dec(f[4], "pin X", no), y: dec(f[5], "pin Y", no), ...(radius === undefined ? {} : { radius }) });
    } else if (block === 3) {
      const key = `t:${++nails}`, side = (f[7] || "").trim() === "T" ? "top" : "bottom";
      const x = dec(f[5], "test via X", no), y = dec(f[6], "test via Y", no);
      const radius = optDec(f[8], "test via radius", no);
      const number = (f[3] || "").trim() || "1", name = (f[4] || "").trim() || number;
      ordered.push({ key, ref: `TP:${nails}`, side, position: { x, y } });
      pins.push({ part: key, number, name, net: netOf(f[1]), side, x, y, ...(radius === undefined ? {} : { radius }) });
    }
  });
  if (block === 0) throw new Error(`${format}: no A! block headers were found in the decoded content.`);
  const owners = new Set(pins.map((p) => p.part));
  const drawable = ordered.filter((p) => owners.has(p.key)), omitted = ordered.length - drawable.length;
  const warnings = [];
  if (unknownUnit) warnings.push(`${format}: unrecognized unit line "${unknownUnit}"; coordinates are read as thou (0.001 inch).`);
  if (disconnected) warnings.push(`${disconnected} pins marked UNCONNECTED by the exporter are shown without a net.`);
  if (omitted) warnings.push(`${omitted} components without pins were omitted (the file gives them no position).`);
  if (description) { // tab rows after two header lines: PARTNO, DESCRIPTION, QUANTITY, LOCATIONS
    const rows = description.split(/\r\n|\n|\r/);
    for (let i = 2; i < rows.length; i++) {
      const row = rows[i].replace(/^[ \f\v]+/, "");
      if (!row.trim() || row.startsWith("s")) continue;
      const f = row.split("\t");
      const value = (f[1] || "").trim();
      if (!value) continue;
      for (const loc of (f[3] || "").trim().split(/\s+/)) { const p = parts.get(loc); if (p && p.value === undefined) p.value = value; }
    }
  }
  return { format, parts: drawable, pins, unitsToMm: scale, warnings };
}

const CONTENT_SIGNATURE = /^(?:\xef\xbb\xbf)?\s*(?:A!|UNIT:)/;
const looksLikeText = (d) => {
  if (!d.length) return false;
  let t;
  try { t = new TextDecoder("utf-8", { fatal: true }).decode(d.subarray(0, 4096), { stream: true }); } catch { return false; }
  return !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(t);
};

/** Which key opens the file's first block header, if any: "fz", "cae", "plain", "wrapped" or undefined. */
function sniff(data) {
  if (hasWrappedHeader(data)) return "wrapped";
  if (hasZlibHeader(data)) return "plain";
  if (data.length < 4 + MIN_ZLIB + MIN_ZLIB + 4) return undefined;
  const head = data.subarray(0, 4 + MIN_ZLIB);
  if (hasZlibHeader(rc6Feedback(head, FZ_DEFAULT_KEY))) return "fz";
  if (hasZlibHeader(rc6Feedback(head, CAE_DEFAULT_KEY))) return "cae";
  return undefined;
}

function parse(bytes) {
  if (bytes.length > 64 * 1024 * 1024) throw new Error("FZ/CAE: file exceeds the 64 MiB import limit.");
  const ascii = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(64, bytes.length)).toString("latin1");
  if (CONTENT_SIGNATURE.test(ascii)) return buildBoard(parseContent(text(bytes), undefined, "FZ (decoded content)"));
  if (looksLikeText(bytes)) return null;
  const data = unwrap(bytes);
  const kind = sniff(data);
  if (!kind) throw new Error("FZ/CAE: this file is encrypted with a key the skill does not have; the vendor RC6 key (44 32-bit words) is required.");
  const format = kind === "cae" ? "CAE" : "FZ (RC6)";
  const decoded = kind === "plain" ? data : rc6Feedback(data, kind === "cae" ? CAE_DEFAULT_KEY : FZ_DEFAULT_KEY);
  const c = split(decoded);
  if (!c) throw new Error(`${format}: the container framing is inconsistent.`);
  const content = inflate(c.content), description = inflate(c.description, 16 * 1024 * 1024);
  if ((c.contentBytes !== undefined && c.contentBytes !== content.length) || (c.descBytes !== undefined && c.descBytes !== description.length))
    throw new Error(`${format}: the declared decompressed lengths do not match the streams.`);
  return buildBoard(parseContent(text(content), text(description), format));
}

module.exports = { id: "fz", name: "FZ / CAE boardview", parse, sniff, rc6Feedback, FZ_DEFAULT_KEY, CAE_DEFAULT_KEY };
