# iRepairLab BV — Status

Last updated: 2026-12-28 · Branch: `irepairlab-bv` · History: `git log`

## Working and verified

| Area | Evidence |
|---|---|
| Parser self-tests | `node boardviewer/scripts/formats/selftest.js` → 37 checks pass |
| Legacy viewer renders XZZ (plain + XOR, DES parts) | `python3 tests/browser_render_test.py` → 6/6 pass (2 synthetic fixtures × desktop, iPad landscape, iPad mini portrait, headless Chrome). Failed 6/6 before the blank-canvas fix. |
| Main app (BoardRipper engine) builds | `npm ci && npm run build:lite` in `boardripper/src/frontend` |
| App needs only `boardripper/src/frontend` | Built successfully with no other upstream folder present |
| Diagnose tab | Unit, parity and browser tests, GitHub Actions passed on `3bf4159`: `INTEGRATION_HANDOFF.md` |
| Link from a Service Desk ticket and back | Service Desk browser test with this app's build and a synthetic board |
| Ticket link, second step (live since 2026-12-28) | 2026-12-24: 844 unit tests and 18 Diagnose browser tests pass; run once by script with the real Service Desk 0.3.0 server and a synthetic board, both directions |
| Judgement and automatic saving (live since 2026-12-28) | 2026-12-27: 847 unit tests and 11 Diagnose browser tests on the built app pass; opened from the real Service Desk (branch `feature/0.5.0`) with a synthetic board, the reading and its judgement appear on the ticket without a save button |
| Simple screen for a ticket (live since 2026-12-28) | 2026-12-28: 847 unit tests and 12 Diagnose browser tests on the built app pass (Chromium). One step at a time, fewer than 12 buttons in sight while measuring (78 before). Not tried on a real iPad or with a real board file |
| Saved readings open by a tap, the four answers are one choice, a ring on the selected pin (**not live yet**) | 2026-12-30: 850 unit tests and 19 Diagnose browser tests on the built app pass (Chromium; mouse, and touch at iPad sizes). Checked on the pixels of the board, top and bottom, with a synthetic two-sided board that has J10000.4. Opened from the real Service Desk (branch `feature/0.5.0`), a changed answer reaches the ticket. Not tried in Safari, on a real iPad or with a real board file. Two older tests in `web-lite.spec.ts` fail since the rebrand: they expect the first app's file name and text |
| Pages deploy | Workflow runs succeed (app at `/`, legacy viewer at `/legacy/`) |
| Live site, `ada3b6a` | 2026-12-28, Chromium at 1180 px: opened from a ticket on the Service Desk test site, a synthetic board, a part tapped, its pin chosen, one reading judged; 8 buttons in sight; it appeared on the ticket by itself. `/legacy/` answers 200. The version before is `be05a9d` |
| Live site, `be05a9d` | 2026-12-28, Chromium at 1180 px: opened from a ticket on the Service Desk test site, a synthetic board, one reading judged; it appeared on the ticket by itself. `/legacy/` answers 200. The version before is `411c33d` |
| Live site, `411c33d` | 2026-12-24, Chromium at 1440, 1180 and 820 px: a synthetic board opened, a reading was saved to a case, no page errors. `/legacy/` answers 200 |

## Not yet verified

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
