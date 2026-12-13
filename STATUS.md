# iRepairLab BV — Project Status

Last updated: 2026-12-13  
Active development branch: `irepairlab-bv`  
Production baseline: `main` (do not modify during feature development)

## Mission

Build an independently controlled, browser-based boardview workbench for electronics and motherboard repair.

## Completed repository foundation

- [x] Existing multi-format Node.js parser and format adapters retained.
- [x] Existing XZZ-specific legacy renderer retained.
- [x] Browser app shell and normalized-JSON viewer.
- [x] Viewer hardened for optional coordinate bounds and outline point forms, safer text rendering, warning notices and touch pointer lifecycle.
- [x] Mobile/tablet layout and accessible labels improved.
- [x] Browser file picker no longer filters to JSON; supports selecting multiple files from iPad Files.
- [x] UI reports that native files are selected locally but not yet parsed; normalized JSON remains the working import path.
- [x] GitHub Pages workflow configured to request site enablement.
- [x] Product specification, architecture, data model and test plan documented.
- [x] Public reference audit of TRACE Boardviewer and XZZPCB-ImHex recorded.

## Current viewer scope

**Implemented:** static browser viewer for normalized JSON; component/net search; pin and component position plotting; selection details; stored diode/voltage fields when present; pan, zoom and fit-to-board.

**Not implemented or not verified:** direct raw-file browser parsing (native files can now be selected but cannot yet be parsed); full board copper geometry renderer; generalized track/arc/via/pad rendering; layer manager; net geometry tracing; representative regression fixture suite; large-board performance; iPad Safari QA.

This is an early preview, not a complete boardview replacement.

## Hosting status

- [x] GitHub Actions Pages workflow exists and publishes `boardviewer/web/`.
- [x] Initial deployment attempt inspected; it failed in `actions/configure-pages` because no Pages site was configured (HTTP 404).
- [x] Workflow updated to request Pages enablement using the action's `enablement: true` option.
- [ ] Subsequent deployment run succeeded.
- [ ] Hosted URL verified.

Repository metadata reported the repository as private. If Pages setup remains unavailable, review repository visibility and GitHub plan eligibility, or publish the static site from a public dedicated repository. Do not claim a live URL until the deployment succeeds.

## Reference review

- TRACE Boardviewer demonstrates generated format-support documentation, worker-based processing, regression testing and large-board performance QA. Its repository README identifies MIT licensing.
- XZZPCB-ImHex provides independent XZZ format research, ImHex patterns, Python decryption and OpenBoardData parsing references. GitHub repository metadata did not identify a license; do not copy or redistribute its code without establishing permission.
- Reference projects are used for engineering study; iRepairLab BV remains independently maintained.

## Next milestones

### P0 — Hosting
1. Run the updated Pages workflow.
2. Inspect the workflow result.
3. Verify the deployed URL and access behavior.
4. Record hosting constraints.

### P1 — Viewer correctness
1. Run syntax checks and parser self-tests.
2. Test real normalized parser output.
3. Verify coordinate and outline conventions against fixtures.
4. Add parser/viewer regression tests.

### P2 — Repair-grade viewer
1. Browser-compatible raw-file parsing by byte detection.
2. Full geometry schema and renderer.
3. Layer visibility and net highlighting.
4. Net/component cross-navigation.
5. Large-board and iPad validation.

## Engineering rules

- Product name: **iRepairLab BV**.
- Continue on `irepairlab-bv`; leave `main` untouched until explicit promotion.
- Preserve existing parser adapters and legacy XZZ viewer.
- Detect formats by bytes, not extension.
- Never invent geometry, connectivity, side, diode or voltage values.
- Keep parsed, recognized-only, unverified and unsupported states distinct.
- Record actual commands and results; never mark a test or deployment successful unless verified.


## Hosted browser native import update

- Bundled browser parser now exposes XZZ PCB, Landrex/TestLink BRD (encoded/plain), TOPTEST BRD2 and GenCAD 1.4 adapters.
- Added a browser Buffer polyfill for the text-format adapters.
- Hosted import reads the selected file locally; it does not upload board files.
- Normalized JSON import remains available.
- Validated uploaded fixture signatures/structure during implementation: XZZ PCB magic; encoded BRD signature and decoded section counts (147 outline, 4,191 parts, 13,931 pins, 704 nails); GenCAD 1.4 header and units.
- Limitation: fixture-level parser execution on the uploaded binaries and iPad Safari rendering have not yet been independently confirmed. Full copper-track/via/footprint-layer rendering is not included in this milestone.

- [x] Integrated the full-layer renderer into the main iRepairLab BV workbench with in-app view switching.
- [x] Preserved the existing normalized/native parser explorer as the Board explorer view.
- [ ] Unify board-file import between the explorer and full-layer renderer; add `.obdata` companion-file association.

- [x] Main workbench detects ImHex XZZPCB JSON (`main_data_block`) and routes it to the integrated full-layer renderer.
- [x] Normalized JSON import remains routed to the component/net explorer.
- [ ] Validate the ImHex import with a real exported JSON fixture and unify companion `.obdata` import.

- [x] Raw XZZ `.pcb` files now route directly through `RawPCBParser` into the integrated full-layer renderer.
- [x] ImHex XZZ JSON and raw XZZ PCB share the same full-layer canvas path.
- [ ] Verify visible geometry against the user's iPad mini 6 board fixture; `.obdata` companion integration remains pending.
