# Baseline audit — before the Circuit Sequencer integration (2026-12-23)

| Repository | Branch | Commit | Deployment | Test status |
|---|---|---|---|---|
| Wachenanggo/xzzpcb-parser-skill | `irepairlab-bv` | `e26c811` | https://wachenanggo.github.io/xzzpcb-parser-skill/ (GitHub Pages, HTTP 200) | Parser self-test 37 checks passed; app unit tests 797 passed, 12 skipped; `build:lite` succeeded |
| Wachenanggo/circuit-sequencer-skill- (private) | default branch | `0968075` | none | 90 tests OK, 1 skipped |
| turkert/openrepairpos (MIT, reference only) | default branch | `45b21c7` | none of ours | 14 of 14 passed |

## What the live site already had

Component, pin and net inspection, net highlighting, copper layers, minimap, 3D view, worklists,
PDF link, about 20 board formats, offline copy. The older Canvas 2D viewer (`render_layers.js`)
is at `/legacy/`; the main app draws with PixiJS.

## What was missing

- One set of components, pins and nets that the diagnostic rules can read, with the source of each value.
- Reference voltages stored in XZZ files (`===电压`). The app ignored them.
- Evidence classes, readings with power state and safety checks, repair cases, next test, report.
- Net graph and path between two nets. Charging sequence inside the app. A link from a repair ticket.

## Problems found

- The main app rejected `tests/fixtures/synthetic_plain.pcb`. Cause: the fixture, not the app. It uses a
  shortened record layout that real XZZ files do not have. A fixture with the documented layout was added.
- Two older app tests fail since the rebrand, because they expect upstream wording
  (`tests/web-lite.spec.ts`, lines 80 and 136). They were not changed.
- No real XZZ board has been tested. None is in the repository and none was supplied.
