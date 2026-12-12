/* formats/cfb.js
 * OLE compound file (MS-CFB, version 3, 512-byte sectors) reader used by the
 * Altium PcbDoc adapter. Follows [MS-CFB]; structure follows TRACE Boardviewer's
 * altium-cfb.ts (MIT). Bounded (directory entries, storage depth, extraction
 * budget) and detects FAT-chain cycles. Returns { paths, stream(path) }.
 */
"use strict";

const MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const MAXREGSECT = 0xfffffffa, ENDOFCHAIN = 0xfffffffe, NOSTREAM = 0xffffffff;
const MAX_ENTRIES = 100000, MAX_DEPTH = 8;

function readCompound(data) {
  const bad = (m) => { throw new Error(`Compound file ${m}.`); };
  if (data.length < 512) bad("is shorter than its 512-byte header");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u16 = (a) => view.getUint16(a, true), u32 = (a) => view.getUint32(a, true);
  const version = u16(26), shift = u16(30);
  if (u16(28) !== 0xfffe) bad("has an invalid byte-order mark");
  if (version === 4 && shift === 12) throw new Error("Compound file uses 4096-byte sectors (version 4), which is not supported.");
  if (version !== 3 || shift !== 9 || u16(32) !== 6 || u32(56) !== 4096) bad(`uses an unsupported layout (version ${version}, sector shift ${shift})`);
  const sectorSize = 512, sectorCount = Math.floor(data.length / sectorSize) - 1, perSector = sectorSize / 4;
  const sector = (i) => {
    if (i >= sectorCount) bad(`references sector ${i > MAXREGSECT ? "with a reserved id" : i} outside the file (${sectorCount} sectors)`);
    return data.subarray((i + 1) * sectorSize, (i + 2) * sectorSize);
  };
  const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const fatCount = u32(44), difatCount = u32(72);
  if (fatCount < 1 || fatCount > sectorCount || difatCount > sectorCount) bad(`declares ${fatCount} FAT and ${difatCount} DIFAT sectors for ${sectorCount} sectors`);
  const fatSectors = [];
  for (let i = 0; i < 109 && fatSectors.length < fatCount; i++) fatSectors.push(u32(76 + i * 4));
  for (let next = u32(68), used = 0; fatSectors.length < fatCount; used++) {
    if (used >= difatCount) bad("lists fewer FAT sectors than it declares");
    const c = dv(sector(next));
    for (let i = 0; i < perSector - 1 && fatSectors.length < fatCount; i++) fatSectors.push(c.getUint32(i * 4, true));
    next = c.getUint32((perSector - 1) * 4, true);
  }
  const fatViews = fatSectors.map((i) => dv(sector(i)));
  const fat = (i) => { const o = fatViews[Math.floor(i / perSector)]; if (!o) bad(`references allocation entry ${i} outside the FAT`); return o.getUint32((i % perSector) * 4, true); };
  const chain = (start, count, label) => {
    if (count > sectorCount) bad(`${label} needs ${count} sectors but the file has ${sectorCount}`);
    const out = [], seen = new Set();
    for (let at = start; out.length < count;) {
      if (at >= sectorCount) bad(`${label} ends after ${out.length} of ${count} sectors`);
      if (seen.has(at)) bad(`${label} loops back to sector ${at}`);
      seen.add(at); out.push(at);
      if (out.length < count) at = fat(at);
    }
    return out;
  };
  let spent = 0;
  const spend = (n, label) => { spent += n; if (spent > data.length * 2) throw new Error(`Compound file ${label} exceeds the extraction budget.`); };
  const readChain = (start, size, label) => {
    spend(size, label);
    if (size > sectorCount * sectorSize) bad(`${label} claims ${size} bytes in a file of ${data.length}`);
    const out = new Uint8Array(size);
    chain(start, Math.ceil(size / sectorSize), label).forEach((s, order) => out.set(sector(s).subarray(0, Math.min(sectorSize, size - order * sectorSize)), order * sectorSize));
    return out;
  };

  const directory = [];
  for (let at = u32(48), seen = new Set(); at !== ENDOFCHAIN; at = fat(at)) {
    if (at >= sectorCount) bad("has a directory chain that leaves the file");
    if (seen.has(at)) bad("has a looping directory chain");
    seen.add(at); directory.push(at);
    if (directory.length * (sectorSize / 128) > MAX_ENTRIES) throw new Error("Compound file has too many directory entries.");
  }
  if (!directory.length) bad("has no directory");
  const entries = [];
  for (const s of directory) {
    const c = dv(sector(s));
    for (let off = 0; off < sectorSize; off += 128) {
      const type = c.getUint8(off + 66), nameBytes = c.getUint16(off + 64, true);
      if (type !== 0 && ![1, 2, 5].includes(type)) bad(`has directory entry ${entries.length} with unknown type ${type}`);
      if (type !== 0 && (nameBytes < 2 || nameBytes > 64 || nameBytes % 2)) bad(`has directory entry ${entries.length} with an invalid name length`);
      let name = "";
      if (type !== 0) for (let u = 0; u < nameBytes / 2 - 1; u++) name += String.fromCharCode(c.getUint16(off + u * 2, true));
      entries.push({ name, type, left: c.getUint32(off + 68, true), right: c.getUint32(off + 72, true), child: c.getUint32(off + 76, true), start: c.getUint32(off + 116, true), size: c.getUint32(off + 120, true) });
    }
  }
  if (entries[0].type !== 5) bad("has no root entry");
  const byPath = new Map(), paths = [], visited = new Uint8Array(entries.length);
  visited[0] = 1;
  const pending = [{ node: entries[0].child, prefix: "", depth: 1 }];
  while (pending.length) {
    const { node, prefix, depth } = pending.pop();
    if (node === NOSTREAM) continue;
    if (node >= entries.length) bad("has a directory link outside the directory");
    if (visited[node]) bad("has a directory entry that is linked twice");
    visited[node] = 1;
    const e = entries[node];
    if (e.type !== 1 && e.type !== 2) bad(`has a directory link to an entry of type ${e.type}`);
    if (depth > MAX_DEPTH) throw new Error("Compound file nests storages too deeply.");
    const path = `${prefix}/${e.name}`;
    if (byPath.has(path.toUpperCase())) bad(`has two entries named ${path.slice(0, 80)}`);
    byPath.set(path.toUpperCase(), e); paths.push(path);
    pending.push({ node: e.left, prefix, depth }, { node: e.right, prefix, depth });
    if (e.type === 1) pending.push({ node: e.child, prefix: path, depth: depth + 1 });
  }

  let mini;
  const miniStore = () => mini || (mini = {
    container: readChain(entries[0].start, entries[0].size, "mini-stream container"),
    table: dv(u32(64) ? readChain(u32(60), u32(64) * sectorSize, "mini FAT") : new Uint8Array(0)),
  });
  const readMini = (e, label) => {
    const { container, table } = miniStore(), count = Math.ceil(e.size / 64);
    spend(e.size, label);
    if (count * 64 > container.length + 63) bad(`${label} is larger than the mini-stream`);
    const out = new Uint8Array(e.size), seen = new Set();
    for (let at = e.start, done = 0; done < count; done++) {
      if (at >= container.length / 64 || seen.has(at)) bad(`${label} has an invalid mini-sector chain`);
      seen.add(at);
      out.set(container.subarray(at * 64, at * 64 + Math.min(64, e.size - done * 64)), done * 64);
      if (done + 1 < count) { if ((at + 1) * 4 > table.byteLength) bad(`${label} leaves the mini FAT`); at = table.getUint32(at * 4, true); }
    }
    return out;
  };
  return {
    paths,
    stream(path) {
      const e = byPath.get(path.toUpperCase());
      if (!e || e.type !== 2) return undefined;
      if (!e.size) return new Uint8Array(0);
      return e.size < 4096 ? readMini(e, `stream ${path}`) : readChain(e.start, e.size, `stream ${path}`);
    },
  };
}

module.exports = { MAGIC, readCompound };
