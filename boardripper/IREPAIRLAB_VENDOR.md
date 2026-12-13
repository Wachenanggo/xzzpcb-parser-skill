# BoardRipper — vendored copy inside iRepairLab BV

This folder is an unmodified copy of **BoardRipper** by Alexey Inwerp (RipperDoc).

- Upstream: https://github.com/AlexeyInwerp/BoardRipper
- Upstream commit: `87b58759d2923a5fe7187f8e990343b540f26177` (2026-12-13), app version 0.55.0
- Copied: every file tracked in that commit (1,157 files), byte-for-byte. No build output, no `node_modules`.
- License: **GNU AGPL-3.0** — see [LICENSE](LICENSE). Third-party notices: [THIRD_PARTY.md](THIRD_PARTY.md). All copyright notices are preserved.

## How iRepairLab BV uses it

The GitHub Pages workflow (`.github/workflows/irepairlab-bv-pages.yml`) builds the backend-free
"lite" app (`src/frontend`, `npm run build:lite`) and publishes it at `<site>/boardripper/`.
The iRepairLab BV top bar links to it. The board files you open are read locally in your browser.

## AGPL obligations we follow

- This repository is public and contains the complete corresponding source of the deployed copy.
- The deployed iRepairLab BV page links to this source.
- Any change to files in this folder must stay under AGPL-3.0, keep the notices, and be recorded below.
- Code copied from this folder into iRepairLab BV's own files makes those files AGPL-3.0 as well.

## Local changes to upstream files

None.

## Updating

Re-copy the tracked files from a newer upstream commit and update the commit hash above.
