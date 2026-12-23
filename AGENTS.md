# AGENTS.md — instructions for AI agents (Claude, ChatGPT, Codex, others)

This repository has four parts:

| Folder | What it is |
|---|---|
| `boardviewer/` | The **boardviewer skill**: `SKILL.md` + Node.js parsers for boardview files (XZZ `.pcb` and others) and repair-diagnosis instructions. |
| `boardripper/` | The **iRepairLab BV** browser app: the BoardRipper engine (AGPL-3.0), rebranded. Published at the site root. |
| `legacy-viewer/` | The earlier iRepairLab XZZ viewer, published at `/legacy/`. |
| `tests/` | Synthetic XZZ fixtures and the browser render test for the legacy viewer. |

There are two kinds of tasks. Pick the section that matches.

---

## A. Diagnosing a board (using the skill)

Follow `boardviewer/SKILL.md`. Short version:

```bash
cd boardviewer/scripts
npm install                                   # once; installs crypto-js and buffer
node parse_board.js /path/to/board-file parsed.board.json
```

`parse_board.js` detects the format from the file's bytes and writes a normalized
board model (millimetres): `format`, `units`, `bounds`, `outline`, `components`,
`pins`, `nets`, `warnings`. For low-level XZZ data, `node parse_pcb.js file.pcb out.json`
writes the raw decoded structure (raw XZZ units, not millimetres).

Charging sequence (TI BQ24780S boards): `node sequence_charging.js <board> --adapter 19.5`.

**Rules (never break these):**
- If parsing fails or reports 0 parts / 0 nets, say the file is unsupported or
  corrupt. Do not guess the board contents.
- Diode and voltage values exist only when the source file stores them. Never
  fill in "typical" values.
- XZZ files have no reliable Top/Bottom side per part. Do not state a side unless
  the user gives it.
- Sharing a net does not prove which part caused the fault. Candidate lists are
  ordered by likelihood (capacitors, protection diodes, ICs, connectors) and are
  suspects, not verdicts.
- Reference readings must be compared with a known-good board.
- Text diagnosis first; a visual board map only if the host can render HTML/SVG.
- Never modify the user's original board file.
- If you cannot run Node.js, say so. Do not claim to have parsed a binary file.

---

## B. Working on this repository

**Branches:** work on `irepairlab-bv`. Never modify `main` unless the owner says so.

**Product name:** use **iRepairLab BV** in user-facing text.

**Engineering rules:**
- Detect file formats by their bytes, never by extension alone.
- Do not fabricate geometry, component side, pin names, diode readings, voltages
  or connectivity. Missing data stays missing and is reported.
- Keep "parsed", "recognized but not parsed" and "unsupported" distinct.
- Reuse the existing parser adapters in `boardviewer/scripts/formats/`; do not
  write a second parser for a format that already has one.
- New format adapter = one reader file + one entry in `formats/registry.js` + a
  self-test case in `formats/selftest.js`.

**BoardRipper (`boardripper/`) is AGPL-3.0:**
- Keep `boardripper/LICENSE` and `boardripper/THIRD_PARTY.md` unchanged.
- Every change or deletion under `boardripper/` must be recorded, with its
  reason, in `boardripper/IREPAIRLAB_VENDOR.md`.
- Do not remove copyright headers. Code copied from `boardripper/` into other
  files makes those files AGPL-3.0 too.
- The repository must stay public while the app is deployed.

**How the pieces connect:**
- `boardviewer/scripts/parse_board.js` → `formats/detect.js` → `formats/registry.js`
  → adapter `parse(bytes)` → normalized model.
- The legacy viewer (`legacy-viewer/`) uses a browser bundle of the same parsers
  (`boardviewer/scripts/browser_entry.js`, bundled with esbuild) plus the XZZ layer
  renderer (`boardviewer/scripts/render_layers.*`, copied in at build time).
- The main app is built from `boardripper/src/frontend` only (`npm run build:lite`).
- `.github/workflows/irepairlab-bv-pages.yml` builds both and publishes:
  app at `/`, legacy viewer at `/legacy/`.

- The Diagnose tab is `boardripper/src/frontend/src/sequencer/` (engine) and `src/panels/diagnose/`
  (screens). It uses `boardviewer/scripts/charging_core.js` through a generated copy: after changing that
  file run `node scripts/sync-charging-core.mjs` in the frontend folder. Read `INTEGRATION_HANDOFF.md` first.

**Tests (run before every commit that touches code):**

```bash
node boardviewer/scripts/formats/selftest.js            # parser self-tests
python3 tests/browser_render_test.py [real.pcb]          # legacy viewer renders XZZ boards
(cd boardripper/src/frontend && npm ci && npm run build:lite)   # main app builds
(cd boardripper/src/frontend && npm run test:unit && npm run i18n:check)
(cd boardripper/src/frontend && npx playwright test --config playwright.lite.config.ts diagnose-panel)
```

The browser test needs Python Playwright and Chrome/Chromium. Fixtures in
`tests/fixtures/` are synthetic (`tests/make_synthetic_xzz.js`); real board files
are not stored in the repository.

**Reporting:** state the exact commands you ran and their results. A successful
GitHub Actions run does not prove the app works; a board loading and rendering
does. Update `STATUS.md` after each milestone with what was verified and what
was not.
