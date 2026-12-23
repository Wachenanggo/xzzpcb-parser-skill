#!/usr/bin/env node
/* sequence_charging.js — charging "working sequence" for a parsed board.
 *
 *   node sequence_charging.js <board file | board.json> [--adapter 19] [--json]
 *
 * Finds the charger IC by its part value, then walks the board's nets from
 * the charger's pins (following 0-ohm / "Short" jumpers) to build:
 *   1. the charging sequence, one step per stage, each with its expected
 *      voltage, and
 *   2. a separate "what to measure" checklist (probe point, expected value,
 *      what to suspect if it is wrong).
 * The two are kept apart on purpose: the sequence explains the order things
 * happen; the checklist is what to put the meter on.
 *
 * Expected voltages come from three sources, and each value says which:
 *   [calc]  worked out from resistor dividers read from the board,
 *   [chip]  a fixed value of the charger chip (its datasheet),
 *   [name]  read from the rail's net name (+3VPCU -> 3.3 V), or the adapter
 *           voltage you pass with --adapter.
 *
 * Charger profiles: BQ24780S (pin map checked against a real board's net
 * names). Profiles and the sequence logic live in charging_core.js.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const { build, toMarkdown, nameVolts, PROFILES } = require("./charging_core.js");

// ---------------------------------------------------------------- loading
function loadBoard(file) {
  if (/\.json$/i.test(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const { detect } = require("./formats/detect.js");
  const { adapterFor } = require("./formats/registry.js");
  const bytes = new Uint8Array(fs.readFileSync(file));
  const d = detect(bytes);
  const a = adapterFor(d.id);
  if (!a) throw new Error(`No reader for ${d.name || "this file"}.`);
  return a.parse(bytes);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--") && !/^\d/.test(a));
  if (!file) { console.error("usage: node sequence_charging.js <board file | board.json> [--adapter 19] [--json]"); process.exit(1); }
  const ai = args.indexOf("--adapter");
  const adapter = ai >= 0 ? Number(args[ai + 1]) : undefined;
  try {
    const r = build(loadBoard(path.resolve(file)), { adapter });
    process.stdout.write(args.includes("--json") ? JSON.stringify(r, null, 2) + "\n" : toMarkdown(r) + "\n");
  } catch (e) {
    console.error(e.message);
    process.exit(3);
  }
}

module.exports = { build, toMarkdown, nameVolts, PROFILES };
