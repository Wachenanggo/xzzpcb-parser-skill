#!/usr/bin/env node
/* parse_pcb.js
 * Headless entry-point for the XZZ (.pcb) boardview parsers.
 *
 * The three parsers in this folder (raw_parser.js, obdata_parser.js,
 * part_data_parser.js) were written for the browser: render_layers.html loads
 * CryptoJS from a CDN and the parsers as plain <script> tags, so they look each
 * other up as GLOBALS (`typeof ObdataParser !== 'undefined'`, etc.) and reach
 * for a global `CryptoJS` to do the DES decryption.
 *
 * This wrapper reproduces that environment under Node so the exact same parsing
 * code runs inside Claude's code-execution sandbox with no browser:
 *   1. require crypto-js and expose it as the global `CryptoJS`,
 *   2. require the three parsers and expose PartDataParser / ObdataParser as
 *      globals (raw_parser.js looks them up by those names), and
 *   3. read a .pcb file, run RawPCBParser.parse(), and emit the structured JSON.
 *
 * Usage:
 *   npm install crypto-js        # once, in this folder (or anywhere on the path)
 *   node parse_pcb.js <input.pcb> [output.json]
 *
 * With no output path the JSON is written to stdout, so it can be piped. A one
 * line summary (part / net counts) is always written to stderr.
 */

"use strict";

const fs = require("fs");
const path = require("path");

// --- resolve crypto-js, wherever it was installed -------------------------
// Try the normal resolution (node_modules beside this file or up the tree)
// first, then a couple of common sandbox locations, so the skill works whether
// `npm install crypto-js` was run in this folder, the skill root, or $HOME.
function loadCryptoJS() {
  const candidates = [
    "crypto-js",
    path.join(__dirname, "node_modules", "crypto-js"),
    path.join(__dirname, "..", "node_modules", "crypto-js"),
  ];
  for (const c of candidates) {
    try {
      return require(c);
    } catch (_) {
      /* try next */
    }
  }
  console.error(
    "ERROR: crypto-js is not installed. Run `npm install crypto-js` " +
      "(in " + __dirname + " or anywhere on the Node module path) and retry."
  );
  process.exit(2);
}

global.CryptoJS = loadCryptoJS();

// --- wire the browser parsers as globals, exactly as the <script> tags do --
// Order matters: part_data_parser and obdata_parser must be defined before
// raw_parser's parse() looks them up.
global.PartDataParser = require(path.join(__dirname, "part_data_parser.js"));
global.ObdataParser = require(path.join(__dirname, "obdata_parser.js"));
const RawPCBParser = require(path.join(__dirname, "raw_parser.js"));

// --- read the input file ---------------------------------------------------
const inputPath = process.argv[2];
const outputPath = process.argv[3];

if (!inputPath) {
  console.error("Usage: node parse_pcb.js <input.pcb> [output.json]");
  process.exit(1);
}
if (!fs.existsSync(inputPath)) {
  console.error("ERROR: input file not found: " + inputPath);
  process.exit(1);
}

const buf = fs.readFileSync(inputPath);
// Hand the parser a clean ArrayBuffer covering exactly this file's bytes.
// (A Node Buffer may be a view into a larger shared pool, so slice precisely.)
const arrayBuffer = buf.buffer.slice(
  buf.byteOffset,
  buf.byteOffset + buf.byteLength
);

// --- parse -----------------------------------------------------------------
// The parsers were written for the browser and chatter on console.log /
// console.info / console.debug, which in Node go to STDOUT. Since this script
// can stream the result JSON to stdout, redirect that chatter to stderr for the
// duration of the parse so stdout carries nothing but the JSON. (console.warn /
// console.error already go to stderr.)
const _stdoutConsole = {
  log: console.log,
  info: console.info,
  debug: console.debug,
};
console.log = console.info = console.debug = (...a) => console.error(...a);

let data;
try {
  data = new RawPCBParser().parse(arrayBuffer);
} catch (err) {
  Object.assign(console, _stdoutConsole);
  console.error("ERROR: failed to parse '" + inputPath + "'.");
  console.error(
    "This usually means the file is not a valid XZZ (.pcb) boardview, is a " +
      "different/newer board format, or is corrupted."
  );
  console.error(String((err && err.stack) || err));
  process.exit(3);
}
// Restore the real stdout console now that parsing is done.
Object.assign(console, _stdoutConsole);

// --- summarise to stderr so the operator gets quick feedback ----------------
const parts =
  data && data.obdata && data.obdata.parts ? data.obdata.parts : {};
const partCount = Object.keys(parts).length;
const netCount =
  data && data.net_index_map ? Object.keys(data.net_index_map).length : 0;
const blockCount = Array.isArray(data.main_data_block)
  ? data.main_data_block.length
  : 0;
console.error(
  "Parsed OK: " +
    partCount +
    " parts, " +
    netCount +
    " nets, " +
    blockCount +
    " data blocks."
);
if (partCount === 0 && netCount === 0) {
  console.error(
    "WARNING: 0 parts and 0 nets were extracted. The file loaded but yielded " +
      "no components/nets — likely an unsupported board variant."
  );
}

// --- emit JSON --------------------------------------------------------------
const json = JSON.stringify(data, null, 2);
if (outputPath) {
  fs.writeFileSync(outputPath, json);
  console.error("Wrote " + outputPath + " (" + json.length + " bytes).");
} else {
  process.stdout.write(json);
}
