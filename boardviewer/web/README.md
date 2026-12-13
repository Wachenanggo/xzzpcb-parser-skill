# iRepairLab BV — hosted browser preview

iRepairLab BV is an independent browser-based boardview workbench under active development.

## Current hosted milestone

This static client-side viewer accepts **normalized board JSON** produced by the repository parser. It provides a component/net explorer and search, pin and component location plotting, selection details, pan, zoom, and fit-to-board.

## Important limitation

This build does **not** yet parse raw boardview files in the browser. Run the Node parser first and open its JSON output. This build also does not yet render full copper traces, arcs, vias or complete footprints. It is an early hosted preview, not a complete replacement for full-featured boardview software.

## Generate a normalized JSON file

From the repository root:

```bash
cd boardviewer/scripts
npm install
node parse_board.js /path/to/board-file parsed.board.json
```

Open the hosted page and choose `parsed.board.json`.

## Hosting

The GitHub Actions workflow publishes `boardviewer/web/`. The repository administrator must enable GitHub Pages and select **GitHub Actions** as the build/deployment source in Settings → Pages. For a private repository, Pages availability depends on GitHub plan and repository settings.

See root `SPEC.md`, `ARCHITECTURE.md`, `DATA_MODEL.md`, `TEST_PLAN.md` and `STATUS.md`.
