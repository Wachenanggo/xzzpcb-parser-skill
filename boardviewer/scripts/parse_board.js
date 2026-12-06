#!/usr/bin/env node
/* parse_board.js — multi-format board entry-point.
 *
 * Detects a board file by its bytes (not its extension), dispatches to the
 * matching adapter, and writes the skill's normalized board model as JSON
 * (components, pins, nets, outline, bounds — coordinates in millimetres).
 *
 * This generalizes parse_pcb.js (XZZ-only), inspired by TRACE Boardviewer's
 * per-format adapter architecture. Formats the skill does not yet parse are
 * RECOGNIZED and named, with a pointer to TRACE for now.
 *
 * Usage:
 *   npm install crypto-js        # once (needed for XZZ decryption)
 *   node parse_board.js <board-file> [output.json]
 *
 * Exit codes: 0 ok · 1 usage/not found · 2 missing dependency · 3 parse error
 *   · 4 unrecognized format · 5 recognized but not yet supported here.
 */
"use strict";

const fs = require("fs");
const { detect } = require("./formats/detect.js");
const { adapterFor } = require("./formats/registry.js");

const inputPath = process.argv[2];
const outputPath = process.argv[3];
if (!inputPath) {
  console.error("Usage: node parse_board.js <board-file> [output.json]");
  process.exit(1);
}
if (!fs.existsSync(inputPath)) {
  console.error("ERROR: file not found: " + inputPath);
  process.exit(1);
}

const bytes = new Uint8Array(fs.readFileSync(inputPath));
const info = detect(bytes);
if (!info) {
  console.error("ERROR: unrecognized file — the bytes match no known board format.");
  process.exit(4);
}
console.error(`Detected: ${info.name}`);

if (!info.supported) {
  console.error(
    `This format is recognized but not yet parsed by this skill.` +
      (info.note ? ` ${info.note}` : "") +
      `\nOpen it in TRACE Boardviewer (https://trace-boardviewer.github.io/).`
  );
  process.exit(5);
}

const adapter = adapterFor(info.id);
if (!adapter) {
  console.error(`ERROR: no adapter registered for '${info.id}'.`);
  process.exit(5);
}

// XZZ parsers chatter on stdout via console.log; route to stderr so stdout is pure JSON.
const _log = { log: console.log, info: console.info, debug: console.debug };
console.log = console.info = console.debug = (...a) => console.error(...a);

let board;
try {
  board = adapter.parse(bytes);
} catch (err) {
  Object.assign(console, _log);
  console.error("ERROR: failed to parse as " + info.name + ".");
  console.error(String((err && err.stack) || err));
  process.exit(3);
}
Object.assign(console, _log);

const parts = board.components.length;
const nets = board.nets.length;
const pins = board.pins.length;
console.error(`Parsed OK: ${parts} components, ${pins} pins, ${nets} nets, outline ${board.outline.length} points.`);
if (board.warnings && board.warnings.length) for (const w of board.warnings) console.error("note: " + w);

const json = JSON.stringify(board, null, 2);
if (outputPath) {
  fs.writeFileSync(outputPath, json);
  console.error(`Wrote ${outputPath} (${json.length} bytes).`);
} else {
  process.stdout.write(json);
}
