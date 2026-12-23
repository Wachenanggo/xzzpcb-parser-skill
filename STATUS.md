# iRepairLab BV — Status

Last updated: 2026-12-23 · Branch: `irepairlab-bv` · History: `git log`

## Working and verified

| Area | Evidence |
|---|---|
| Parser self-tests | `node boardviewer/scripts/formats/selftest.js` → 37 checks pass |
| Legacy viewer renders XZZ (plain + XOR, DES parts) | `python3 tests/browser_render_test.py` → 6/6 pass (2 synthetic fixtures × desktop, iPad landscape, iPad mini portrait, headless Chrome). Failed 6/6 before the blank-canvas fix. |
| Main app (BoardRipper engine) builds | `npm ci && npm run build:lite` in `boardripper/src/frontend` |
| App needs only `boardripper/src/frontend` | Built successfully with no other upstream folder present |
| Diagnose tab (branch only) | Unit, parity and browser tests, GitHub Actions passed on `3bf4159`: `INTEGRATION_HANDOFF.md` |
| Link from a Service Desk ticket and back (branch only) | Service Desk browser test with this app's build and a synthetic board |
| Pages deploy | Workflow runs succeed (app at `/`, legacy viewer at `/legacy/`) |

## Not yet verified

- [ ] The Diagnose tab on the live site (on branch `claude/fervent-gates-fvgs8h`, not merged).
- [ ] A **real** XZZ `.pcb` board in the main app and the legacy viewer (only synthetic fixtures so far; the earlier rejection was the fixture's own layout, see `BASELINE_AUDIT.md`).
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
2. Merge the Diagnose tab after the owner's OK, then check it on the iPad.
3. Finish the rebrand (translations).
