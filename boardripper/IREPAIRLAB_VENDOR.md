# BoardRipper — vendored copy inside iRepairLab BV

This folder is an unmodified copy of **BoardRipper** by Alexey Inwerp (RipperDoc).

- Upstream: https://github.com/AlexeyInwerp/BoardRipper
- Upstream commit: `87b58759d2923a5fe7187f8e990343b540f26177` (2026-12-13), app version 0.55.0
- Copied: every file tracked in that commit (1,157 files), byte-for-byte. No build output, no `node_modules`.
  Parts not used by the browser app were later removed (see below); the full original is at the upstream commit.
- License: **GNU AGPL-3.0** — see [LICENSE](LICENSE). Third-party notices: [THIRD_PARTY.md](THIRD_PARTY.md). All copyright notices are preserved.

## How iRepairLab BV uses it

iRepairLab BV is the BoardRipper engine, rebranded. The GitHub Pages workflow
(`.github/workflows/irepairlab-bv-pages.yml`) builds the backend-free "lite" app
(`src/frontend`, `npm run build:lite`) and publishes it at the site root. The older XZZ
viewer (`boardviewer/web/`) is published at `<site>/legacy/`. Board files are read locally in the browser.

The service worker's navigation fallback excludes `/legacy/` (`vite.config.ts`, `navigateFallbackDenylist`).

## AGPL obligations we follow

- This repository is public and contains the complete corresponding source of the deployed copy.
- The deployed iRepairLab BV page links to this source.
- Any change to files in this folder must stay under AGPL-3.0, keep the notices, and be recorded below.
- Code copied from this folder into iRepairLab BV's own files makes those files AGPL-3.0 as well.

## Local changes to upstream files (AGPL-3.0 §5: modified files are marked)

Only user-visible names and credits were changed. Logic, parsers and formats are unchanged.
Files changed relative to upstream commit `87b5875`:

- `boardripper/src/frontend/index.html`
- `boardripper/src/frontend/src/App.tsx`
- `boardripper/src/frontend/src/components/BoardSidebar.tsx`
- `boardripper/src/frontend/src/components/DesktopUpdateBadge.tsx`
- `boardripper/src/frontend/src/components/FZKeyDialog.tsx`
- `boardripper/src/frontend/src/components/FirstRunSetup.tsx`
- `boardripper/src/frontend/src/components/FolderLibraryControls.tsx`
- `boardripper/src/frontend/src/components/RootErrorBoundary.tsx`
- `boardripper/src/frontend/src/components/StatusBar.tsx`
- `boardripper/src/frontend/src/components/Toolbar.tsx`
- `boardripper/src/frontend/src/components/TranslationCorrection.tsx`
- `boardripper/src/frontend/src/components/UpdateProgressOverlay.tsx`
- `boardripper/src/frontend/src/components/UpdatePrompt.tsx`
- `boardripper/src/frontend/src/components/WelcomeSetup.tsx`
- `boardripper/src/frontend/src/components/home/HomeBackdrop.tsx`
- `boardripper/src/frontend/src/panels/AssistantPanel.tsx`
- `boardripper/src/frontend/src/panels/LibraryPanel.tsx`
- `boardripper/src/frontend/src/panels/SettingsPanel.tsx`
- `boardripper/src/frontend/src/panels/settings/IntegrationsSection.tsx`
- `boardripper/src/frontend/src/parsers/bdv-asc-parser.ts`
- `boardripper/src/frontend/src/parsers/eagle-parser.ts`
- `boardripper/src/frontend/src/parsers/xzz-parser.ts`
- `boardripper/src/frontend/src/store/assistant-store.ts`
- `boardripper/src/frontend/src/store/databank-store.ts`
- `boardripper/src/frontend/src/store/mcp-bridge.ts`
- `boardripper/src/frontend/src/store/mcp-clients.ts`
- `boardripper/src/frontend/src/store/stale-build.ts`
- `boardripper/src/frontend/vite.config.ts`

Changes:
- Product name **BoardRipper** → **iRepairLab BV** in visible strings, page title, PWA name, error text, and welcome banner.
- About box: removed the upstream author's donation request; added attribution and links to upstream and iRepairLab BV source.
- Service worker: `/legacy/` excluded from the navigation fallback.

Not yet changed (known gaps):
- Code comments and the internal `BOARDRIPPER_TOKEN` environment variable (AI assistant connector) keep the old name.
- Upstream author credit is kept in the About box and footer by the author's name (AGPL legal notice).

### Home screen, logo and naming (2026-12-14)

- Logo and icons: `public/logo.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`,
  `icon-512-maskable.png` replaced with the iRepairLab "iR" monogram; new
  `src/assets/irepairlab-logo.png` (iRepairLab logo, owned by iRepairLab, not AGPL-licensed artwork from upstream).
- `src/components/home/HomeBackdrop.tsx`: retro ASCII banner and random rants replaced by the
  iRepairLab logo and a one-line description; Open buttons moved directly under it; language,
  scale and quality cards folded into a closed "Display and performance" section; release-notes
  card hidden in the browser build (it needs the update server); footer shows the AGPL notice
  with links to this source and to upstream BoardRipper.
- `src/components/home/rants.ts`: removed (only used by the old banner).
- `src/index.css`: hero styles replace banner styles; Open card frame removed.
- "BoardRipper" replaced by "iRepairLab BV" in all user-visible text: source strings,
  `src/i18n/locales/*.json` (+ `*.state.json` fingerprints), `instructions*.md`, theme names.
  Kept on purpose: the upstream author credit in the About box (`about.author`) and the
  upstream links, which are the AGPL legal notices. Code comments, internal storage keys and
  file names are unchanged.
- Status bar: shows only "iRepairLab BV v{version}" (format list moved to its tooltip).
- Toolbar "Offline copy": saved file is named `irepairlab-bv-offline.html`; the Pages workflow
  now builds the offline file so the button works.
- New translation keys (de/es/ru/zh-CN, machine-translated): `about.irepairlabSource`,
  `home.display.title`, `home.hero.lede`; removed keys `about.donate`, `about.support`.

### Board view, touch and wording (2026-12-14, second pass)

- Credit no longer uses the upstream product name in the UI: About box reads "Based on software
  by Alexey Lavrov (RipperDoc, Munich), modified for iRepairLab BV"; footer reads "based on work
  by Alexey Lavrov" linking to the upstream source. AGPL notice and both source links kept.
- AI-connector snippets (`src/store/mcp-clients.ts`, + test): server name `irepairlab-bv`, token
  variable `IREPAIRLAB_BV_TOKEN`. Settings search keyword updated.
- `src/renderer/BoardRenderer.ts`: fit-to-board fits the visible area (minus the open board
  sidebar and the docked overlay bar), so the board is no longer hidden under the sidebar.
  The corner readout shows zoom only; fps and label count only with the performance overlay on.
- `src/panels/BoardViewerPanel.tsx`: the layers sidebar auto-opens only when the panel is at least
  900 px wide, and the board is refitted once after it opens.
- `src/components/BoardSidebar.tsx` + `src/index.css`: the board overlay bar wraps before the open
  sidebar (its last buttons used to sit under it). Touch screens (pointer: coarse): board toolbar
  buttons 40 px instead of 28 px.
- `src/store/render-settings.ts`: minimap defaults to "while panning"; one-time migration
  (`irepairlab-minimap-onpan-v1`) moves installs that were always-on back.
- `instructions*.md` (all languages): Open button name, Ctrl+O/Ctrl+P with Mac keys, the panel
  button, tablet press-and-hold for the context menu and worklist, cache sentence without the
  board-database claim (no database in the browser build), feedback link to this repository.
- Label "Chrome" (theme colour row) renamed "Toolbars" in all languages.

## Diagnostic workspace (2026-12-23)

Reason: Circuit Sequencer's diagnostic rules on the open board. See `INTEGRATION_HANDOFF.md`.

- Added: `src/sequencer/`, `src/panels/DiagnosePanel.tsx`, `src/panels/diagnose/`,
  `scripts/sync-charging-core.mjs`, `tests/diagnose-panel.spec.ts`.
  A case opened from a ticket has a "Back to ticket" link.
- `src/parsers/xzz-parser.ts`, `types.ts`, `index.ts`: read the stored net voltages (`===电压`
  section) into `BoardData.netVoltages`; they were ignored.
- `src/store/board-cache.ts`: cache the voltages; PARSER_VERSION 120 → 121 so cached boards are re-read.
- `src/components/Sidebar.tsx`, `Sidebar.utils.ts`: new "Diagnose" tab.
- `src/App.tsx`: load saved cases; open the tab when the address has a ticket.
- `src/index.css`: `dx-*` styles. `src/i18n/locales/*`: the tab name.
- `playwright.lite.config.ts`: runs the new spec; `PW_CHROMIUM` can name an installed browser.

## Service Desk link, second step (2026-12-24)

- `src/sequencer/desk.ts` (new), `ticket-link.ts`, `case-store.ts`: the ticket link can name a part or net, which is selected once the board is open; readings and bench notes of the ticket join the case. Reason: the technician typed them twice. Desk readings are never sent back.
- `src/panels/DiagnosePanel.tsx`, `diagnose/CasesTab.tsx`, `diagnose/AssistTab.tsx`: show the above; "Add to the case" for the suggested next test, marked as a hypothesis.
- `tests/diagnose-panel.spec.ts`, `src/sequencer/sequencer.test.ts`: tests for it.

2026-12-27, a judgement for each reading, saved to the ticket by itself:

- `src/sequencer/measurements.ts`, `repair-case.ts`, `report.ts`, `desk.ts`: the technician's judgement (OK, Not close, Looks shorted, Looks open) and the plain difference with the reference. The app never judges by itself and has no limit values. Reason: the shop saw a number on the ticket, not what it meant.
- `src/sequencer/case-store.ts`: readings, judgements and notes go to the linked ticket by themselves; what could not be sent is kept and sent later. Reason: technicians forgot the save button on the Cases tab.
- `src/panels/DiagnosePanel.tsx`, `diagnose/MeasureTab.tsx`, `diagnose/CasesTab.tsx`, `src/index.css`: Measure first, less used tabs under "More", a line that says whether the work is on the ticket. "Inspect" is now called "Part info". Diode mode is chosen first when the board file has diode readings. The save button on Cases was replaced by "Try again" after a failure.
- `tests/diagnose-panel.spec.ts`, `src/sequencer/sequencer.test.ts`: tests for it.

2026-12-28, simple screen when a board is opened from a ticket (reason: 78 buttons were in sight, technicians did not know where to tap). Nothing is removed: "Show all tools" brings the full app back and is remembered; opening the app without a ticket is unchanged.
- `src/App.tsx`, `src/components/Sidebar.tsx`, `src/index.css` (`.dx-simple`): toolbar, rail, status bar, right panel, extra canvas buttons and the finished loading steps are hidden; Top and Bottom stay, larger. On a phone the panel is below the board.
- `src/components/LoadProgressOverlay.tsx`: class name while nothing failed, so a failed load is still shown.
- `src/panels/BoardViewerPanel.tsx`: no "press and hold" tip in the simple screen.
- `src/sequencer/case-store.ts`: `simple`, `setFull`.
- `src/panels/DiagnosePanel.tsx`, `diagnose/MeasureTab.tsx`: choose the file, tap the pin (or the part, then pick its pin), type, tap one of four answers to save. The answers are now the save buttons, also in the full app; "Save, I am not sure yet" saves without a judgement.
- `diagnose/MeasureTab.tsx` (2026-12-30): when a note or reference is what is missing, the closed part with those fields opens by itself (reason: the message named a field nobody could see).
- `tests/diagnose-panel.spec.ts`: tests for it.

2026-12-30, saved readings, the four answers and the pin on the board are one selection (reason: an answer could not be seen as chosen, a saved reading could not be opened, and the board did not show which pin it was).
- `src/sequencer/reading-store.ts` (new): which reading is open, what is typed but not saved for each pin, and where a saved reading is on the board. The board's own selection stays the only one; an open reading closes when something else is selected.
- `src/panels/diagnose/MeasureTab.tsx`, `src/panels/DiagnosePanel.tsx`: the answers are one choice in the form (they were four save buttons), saved with the button below them; a tap on a card opens the reading. The measured value cannot be changed there. "Saved" is said when it is written on the device.
- `src/sequencer/case-store.ts`, `measurements.ts`: change the answer and the note of a saved reading; `spot` keeps the place of the pin (older readings do not have it and still open).
- `src/store/board-store.ts` (`showPin`, `showNet`, `reveal`), `src/renderer/BoardRenderer.ts` (`drawPinMark`, `revealPins`): a teal ring on the selected pin; the board moves only when the pin is out of sight and keeps its zoom. The ring is also there when a pin is tapped without the Diagnose tab.
- `src/index.css`: the look of the answers, the cards and what is not saved yet.
- `tests/diagnose-readings.spec.ts` (new), `tests/diagnose-panel.spec.ts`, `src/sequencer/sequencer.test.ts`, `playwright.lite.config.ts`: tests for it.

## Removed from upstream (2026-12-13)

iRepairLab BV only ships the browser ("lite") build, which is built from `src/frontend`
alone (verified by building it with no other upstream folder present). These were removed:

| Removed | Reason |
|---|---|
| `landing/` | Upstream marketing website, not part of the app |
| `docs/` except `docs/formats/` and `docs/specs/2026-12-03-photo-overlay-design.md` | Upstream screenshots, plans, research notes and logs. Kept: the format specs and the eagleview MIT license copy that `THIRD_PARTY.md` cites, and the one spec it names |
| `scripts/`, `tools/`, `pldhelper/` | Upstream maintainer tooling (data import, LLM classification, release/deploy helpers, a Go scan helper); not used to build or run the app |
| `NASdeploy*.sh`, `deploy-remote*.sh`, `.release-counter` | Upstream author's personal server deployment and release numbering |
| `.github/` | Upstream CI; nested workflows never run in this repository |
| `.claude/`, `CLAUDE.md` | Upstream AI-agent instructions for that project; misleading for agents working here |
| `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md` | Upstream project history and contacts |

Effects: some code comments and the upstream `README.md` mention removed docs or screenshots,
so those links are dead. No code imports any removed file.

Pending owner decision: the self-hosting parts (`src/backend/`, `Dockerfile`, `docker-compose*.yml`,
`.dockerignore`, `etc-passwd`, `Board Database/`, `desktop/`) are still present.

## Updating

Re-copy the tracked files from a newer upstream commit and update the commit hash above.
