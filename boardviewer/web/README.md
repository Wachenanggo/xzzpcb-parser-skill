# iRepairLab BV — browser viewer

First independent browser-viewer milestone.

## Current scope
- Imports the normalized JSON model emitted by `scripts/parse_board.js`.
- Component and net indexes with search.
- Pin-location canvas, selection details, pan, zoom and fit-to-board.
- Static HTML/CSS/JavaScript suitable for GitHub Pages.

## Current limitation
The existing adapters and `parse_board.js` are Node.js/CommonJS modules. This milestone accepts normalized JSON; it does not yet claim direct browser parsing of raw boardview formats. The next milestone is a browser-compatible parser bundle, preserving the existing parser logic and XZZ decryption dependency.

The existing XZZ viewer at `scripts/render_layers.html` remains untouched.

## Local preview
Generate a normalized model:
```bash
cd boardviewer/scripts
npm install
node parse_board.js /path/to/board-file parsed.board.json
```
Serve the repository with a static HTTP server, open `boardviewer/web/`, and load `parsed.board.json`.

## Hosting
Publish `boardviewer/web` as the static site root only after raw-file import and sample-board validation pass.