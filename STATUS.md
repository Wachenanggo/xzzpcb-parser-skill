# iRepairLab BV — Status

Last updated: 2026-12-13 · Branch: `irepairlab-bv` · History: `git log`

## Working and verified

| Area | Evidence |
|---|---|
| Parser self-tests | `node boardviewer/scripts/formats/selftest.js` → 37 checks pass |
| Legacy viewer renders XZZ (plain + XOR, DES parts) | `python3 tests/browser_render_test.py` → 6/6 pass (2 synthetic fixtures × desktop, iPad landscape, iPad mini portrait, headless Chrome). Failed 6/6 before the blank-canvas fix. |
| Main app (BoardRipper engine) builds | `npm ci && npm run build:lite` in `boardripper/src/frontend` |
| App needs only `boardripper/src/frontend` | Built successfully with no other upstream folder present |
| Pages deploy | Workflow runs succeed (app at `/`, legacy viewer at `/legacy/`) |

## Not yet verified

- [ ] Live site loads. A 404 was reported on `https://wachenanggo.github.io/xzzpcb-parser-skill/`; check Settings → Pages → Source = GitHub Actions.
- [ ] A **real** XZZ `.pcb` board in the main app and the legacy viewer (only synthetic fixtures so far; the main app rejected the minimal synthetic file).
- [ ] iPad Safari on the deployed site.
- [ ] Large-board performance.

## Known gaps

- Main app: code comments, internal storage keys and the `BOARDRIPPER_TOKEN` name still say BoardRipper (not visible to users). New translations are machine-made, not reviewed.
- Legacy viewer: floating control panel covers part of the board on tablets.
- The repository's own code (outside `boardripper/`) has no license file.

## Open decisions

- Keep or delete BoardRipper's self-hosting parts (`src/backend`, Docker files, `Board Database/`, `desktop/`). Not needed for the browser app.

## Next milestones

1. Validate with a real XZZ board; fix anything it exposes.
2. Merge iRepairLab repair features (`.obdata` readings, charging sequence) into the main app.
3. Finish the rebrand (translations).
