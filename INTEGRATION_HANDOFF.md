# Integration handoff — Circuit Sequencer in iRepairLab BV

Last updated: 2026-12-23 · Branch: `claude/fervent-gates-fvgs8h` · Commits: `git log e26c811..`

**Not live yet.** The site deploys from `irepairlab-bv`. Merging needs the owner's OK.

## Completed

New **Diagnose** tab in the left rail:

| Tab | What it does |
|---|---|
| Inspect | Component, pins, nets, stored diode and voltage values, copper, what the file cannot tell |
| Trace | Net graph, and the chain of parts between two nets |
| Measure | Readings with point, power state, ground, reference and its source. Ohms, continuity and diode mode need the "disconnected and discharged" tick |
| Next test | One next measurement, chosen from the net and the readings so far; hypotheses, facts and unknowns are kept apart |
| Charging | BQ24780S only, when that part number is on the board. Working steps and measuring list are separate, and each value says where it comes from |
| Cases | Repair cases saved on the device, notes with evidence class, report, import and export |

Ticket link: `?ticket=IRL-2026-0001` opens a case for that ticket. The Service Desk side is below. The app then shows a simple screen, one step at a time; "Show all tools" opens the full app.

## Files

- `boardripper/src/frontend/src/sequencer/` — engine and tests (`sequencer.test.ts`)
- `boardripper/src/frontend/src/panels/DiagnosePanel.tsx`, `panels/diagnose/` — screens
- `boardripper/src/frontend/tests/diagnose-panel.spec.ts` — browser tests
- `boardviewer/scripts/charging_core.js` — charging rules, shared by the skill and the app. After a
  change run `node scripts/sync-charging-core.mjs` in the frontend folder; a test fails if it was not run.
- `tests/fixtures/synthetic_documented*.pcb`, `.github/workflows/tests.yml`
- Changes to existing BoardRipper files: `boardripper/IREPAIRLAB_VENDOR.md`

## Decisions

1. **Runs in the browser, no server.** GitHub Pages cannot run Python, and the site must work alone.
2. **Moved to TypeScript:** `extract_boardview`, the net graph part of `build_circuit_graph`,
   `build_diagnostic_plan`, `manage_repair_case`, and the evidence rules. Tests compare the board data and
   the case file with the original Python tools.
3. **Still Python, used offline:** the schematic PDF steps, `reconstruct_pin_functions`,
   `analyze_functional_sequence`, `audit_subsystem_graph`. They need a schematic or datasheet.
   "Export board data" and "Export case" write the files they read.
4. **This repository is public and Circuit Sequencer is private.** The rules listed in 2 are now public
   code. No IC library, board data or customer data was copied.
5. **`NC` is not a net.** The Python tool keeps it as one; the app does not, because those pins are not joined.
6. **Board files never leave the device.** A case holds the file name and SHA-256 only.
7. **English only** in the new screens for now.

## Service Desk contract

The desk opens `<viewer>/?ticket=<number>#desk=<https origin>&grant=<token>`. The grant covers one ticket,
is short-lived, and sits after `#` so it is not sent to GitHub. The technician accepts the desk address once.

- `GET {desk}/api/v1/integrations/boardviewer/context` → `{ticket:{number,status}, device:{family,model,board_number,board_revision}, symptom, technician}`
- `PUT {desk}/api/v1/integrations/boardviewer/case` with `{case}` → `{saved_at, measurements}`. Repeating it with the same `case_id` must not duplicate.
- The app sends the case by itself after each change. `irepairlab.measurements[i].judgement` is `normal`, `abnormal`, `short_suspected`, `open_suspected` or null: the technician's own word, never the app's. `reference` has `value`, `open`, `raw` and `source`. A desk that does not know `judgement` ignores it.
- `Authorization: Bearer <grant>`; 401 means expired. CORS: `https://wachenanggo.github.io`.

## Test results (2026-12-23)

| Command | Result |
|---|---|
| `node boardviewer/scripts/formats/selftest.js` | 37 checks passed |
| `python3 tests/browser_render_test.py` | 12 of 12 passed (4 synthetic files, 3 screen sizes) |
| `CIRCUIT_SEQUENCER_DIR=<checkout> npm run test:unit` | 842 passed, 12 skipped. Without the variable the 2 Python comparison tests are skipped |
| `npm run i18n:check` | passed |
| `npx playwright test --config playwright.lite.config.ts diagnose-panel --project lite-dist-subpath` | 7 passed on the built app |
| The whole lite suite, dev server and built app | 57 passed, 7 skipped, 4 failed: the two old rebrand tests, in both setups (see `BASELINE_AUDIT.md`) |
| `npm run build:lite`, `npm run build:offline` | succeeded |
| Net view, component view, next test and path on 6,000 parts | 29 ms in Node, not on an iPad |

GitHub Actions `Tests` passed on `3bf4159`. The app job uses `ubuntu-24.04` because Playwright 1.58 does not support 26.04.

## Not verified

- A real XZZ board. All XZZ tests use synthetic files.
- A real iPad. Tests used Chromium at iPad sizes with touch, which is not Safari.

## Next actions

1. Done 2026-12-24: `411c33d` is live. The version before it was `e26c811`.
2. Open the live site on the iPad, load a real XZZ board, and go through the six tabs.
3. The Service Desk that answers these endpoints is in the private repository
   `irepairlab-service-desk`. Its browser test opened this app from a ticket, saved a reading twice, and found one
   reading on the ticket (synthetic board, local servers).
