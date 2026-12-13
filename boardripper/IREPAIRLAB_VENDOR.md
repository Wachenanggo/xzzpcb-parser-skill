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
- Translation files (`src/i18n`, about 214 strings) still say BoardRipper in some languages.
- Code comments and the internal `BOARDRIPPER_TOKEN` environment variable (AI assistant connector) keep the old name.
- Upstream "Vibecoded"/RipperDoc credit remains in the status bar, as attribution.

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
