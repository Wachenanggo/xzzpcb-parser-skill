/* formats/detect.js
 * Identify a board file by its BYTES, not its extension — the same principle
 * TRACE Boardviewer uses (a file extension never selects a parser).
 *
 * detect(bytes) -> {
 *   id,            // short format id ("xzz", "bvr", "kicad", ...)
 *   name,          // human name
 *   supported,     // true if this skill has a working parser for it
 *   note           // short explanation when not supported
 * }  or null when nothing matches.
 *
 * "supported" formats have an adapter in registry.js. The rest are RECOGNIZED
 * (named with a reason) but not yet parsed here — open them in TRACE Boardviewer
 * (https://trace-boardviewer.github.io/), which reads them.
 */
"use strict";

const ASCII = (bytes, off, str) => {
  if (off + str.length > bytes.length) return false;
  for (let i = 0; i < str.length; i++) if (bytes[off + i] !== str.charCodeAt(i)) return false;
  return true;
};
// First match of an ASCII needle within the first `limit` bytes.
function find(bytes, str, limit) {
  const end = Math.min(bytes.length, limit == null ? bytes.length : limit) - str.length;
  for (let i = 0; i <= end; i++) if (ASCII(bytes, i, str)) return i;
  return -1;
}
// Printable text run near the start (to tell text formats from binary).
function headText(bytes, n = 1024) {
  let bom = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bom = 3;
  let out = "";
  for (let i = bom; i < Math.min(bytes.length, bom + n); i++) out += String.fromCharCode(bytes[i]);
  return out;
}

function detect(bytes) {
  if (!bytes || bytes.length < 4) return null;

  // --- XZZ PCB: "XZZPCB" magic, possibly XOR-obfuscated (key at 0x10). ---
  if (ASCII(bytes, 0, "XZZPCB")) return { id: "xzz", name: "XZZ PCB", supported: true };
  if (bytes.length > 0x10) {
    const key = bytes[0x10];
    let x = true;
    for (let i = 0; i < 6; i++) if ((bytes[i] ^ key) !== "XZZPCB".charCodeAt(i)) { x = false; break; }
    if (x) return { id: "xzz", name: "XZZ PCB (XOR-obfuscated)", supported: true };
  }

  // --- BVR raw boardview: "BVRAW_FORMAT_<n>" line. ---
  const bvrAt = find(bytes, "BVRAW_FORMAT_", 4096);
  if (bvrAt >= 0) {
    const v = bytes[bvrAt + 13];
    return { id: "bvr", name: `BVR raw boardview (BVRAW_FORMAT_${String.fromCharCode(v)})`, supported: true };
  }

  const text = headText(bytes, 2048);

  // --- BV2 text boardview: starts with "#Layout#". ---
  if (/^[ \t\r\n]*#Layout#(?:\r\n|\r|\n|$)/.test(text)) return { id: "bv2", name: "BV2 text boardview", supported: true };

  // --- OpenBoardView BRD family. ---
  if (bytes[0] === 0x23 && bytes[1] === 0xe2 && bytes[2] === 0x63 && bytes[3] === 0x28)
    return { id: "brd", name: "Landrex/TestLink BRD (encoded)", supported: true };
  if (/^\s*str_length\s*:/.test(text)) return { id: "brd", name: "Landrex/TestLink BRD", supported: true };
  if (/^\s*BRDOUT\b/.test(text) || find(bytes, "BRDOUT:", 256) >= 0) return { id: "brd", name: "TOPTEST BRD2", supported: true };

  // --- Honhan BDV / ASC companion dialects. ---
  if (find(bytes, "<<BDV Format", 256) >= 0 || find(bytes, "BDVFile", 256) >= 0 || find(bytes, "<<pins.asc>>", 65536) >= 0 || find(bytes, "dd:1.3?,r?-=bb", 256) >= 0)
    return { id: "bdv", name: "Honhan BDV", supported: true };

  // --- CST binary boardview: u16 count, 4 bytes, u16 4, "CDev". ---
  if (bytes.length >= 12 && bytes[6] === 4 && bytes[7] === 0 && ASCII(bytes, 8, "CDev")) return { id: "cst", name: "CST boardview", supported: true };

  // --- EDA layouts. ---
  if (/^\s*\(kicad_pcb\b/.test(text)) return { id: "kicad", name: "KiCad PCB", supported: true };
  if (/<\?xml/.test(text) && /<eagle\b/.test(text)) return { id: "eagle", name: "EAGLE board XML", supported: true };
  // Altium PcbDoc is an OLE compound file (D0 CF 11 E0 A1 B1 1A E1).
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0)
    return { id: "altium", name: "Altium PcbDoc (compound file)", supported: true };
  if (/^(?:\uFEFF)?\s*\|(?:RECORD|HEADER)=/i.test(text)) return { id: "altium", name: "Altium ASCII PcbDoc", supported: true };

  // --- Interchange / fab formats. ---
  if (find(bytes, "$HEADER", 64) >= 0 && find(bytes, "GENCAD", 256) >= 0) return { id: "gencad", name: "GenCAD 1.4", supported: true };
  if (/<\?xml/.test(text) && /IPC-2581/.test(text)) return { id: "ipc2581", name: "IPC-2581", supported: false, note: "fab interchange — roadmap; opens in TRACE." };
  if (/^\s*C\b/.test(text) && find(bytes, "IPC-D-356", 256) >= 0) return { id: "ipc356", name: "IPC-D-356 test netlist", supported: true };
  if (/^(?:P|C)\s/m.test(text.slice(0, 4096)) && /^(?:317|327)/m.test(text.slice(0, 65536))) return { id: "ipc356", name: "IPC-D-356 test netlist", supported: true };
  if (/^%FS|%MOMM|%MOIN|\bG04\b/.test(text)) return { id: "gerber", name: "Gerber RS-274X", supported: false, note: "fab artwork, not a board — opens in TRACE (recognized, not imported)." };

  // --- Archives (EasyEDA Pro / ODB++ ship zipped or tarred). ---
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05))
    return { id: "zip", name: "ZIP archive (EasyEDA Pro / ODB++ / boardview bundle)", supported: false, note: "archive — roadmap; opens in TRACE." };
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return { id: "gz", name: "gzip/tar archive (ODB++)", supported: false, note: "archive — roadmap; opens in TRACE." };

  // --- FZ / CAE: no magic. Accept when the decoded container header is valid, or the decoded content is plain "A!". ---
  if (/^(?:\xef\xbb\xbf)?\s*(?:A!|UNIT:)/.test(headText(bytes, 64))) return { id: "fz", name: "FZ boardview (decoded content)", supported: true };
  try {
    const kind = require("./fz.js").sniff(bytes);
    if (kind) return { id: "fz", name: kind === "cae" ? "CAE (ASRock) boardview" : "FZ (ASUS) boardview", supported: true };
  } catch { /* not FZ */ }

  return null;
}

module.exports = { detect };
