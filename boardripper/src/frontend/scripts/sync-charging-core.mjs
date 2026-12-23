// Regenerates src/sequencer/charging-core.generated.js from
// boardviewer/scripts/charging_core.js, the single source of the charging
// sequence. The app is an ES-module build and that file is CommonJS (the skill
// runs it with plain Node), so it is wrapped, not rewritten.
//   node scripts/sync-charging-core.mjs          write
//   node scripts/sync-charging-core.mjs --check  fail when out of date
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(here, '../../../../boardviewer/scripts/charging_core.js');
const OUT = path.resolve(here, '../src/sequencer/charging-core.generated.js');

export function wrapped() {
  return `// GENERATED from boardviewer/scripts/charging_core.js — do not edit.
// Run: node scripts/sync-charging-core.mjs
/* eslint-disable */
const module = { exports: {} };
(function (module) {
${fs.readFileSync(SRC, 'utf8')}})(module);
export const { build, toMarkdown, nameVolts, PROFILES } = module.exports;
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(OUT, 'utf8') !== wrapped()) { console.error('charging-core.generated.js is out of date'); process.exit(1); }
  } else fs.writeFileSync(OUT, wrapped());
}
