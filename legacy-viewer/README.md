# iRepairLab BV — hosted browser preview

iRepairLab BV is an independent browser-based boardview workbench under active development.

## Current hosted milestone

This static client-side viewer accepts **normalized board JSON** produced by the repository parser. The file picker now allows selecting multiple file types (including native boardview files) from iPad Files without an extension filter. Native files are currently identified in the UI but are **not parsed yet**; use normalized JSON to load a board. It provides a component/net explorer and search, pin and component location plotting, selection details, pan, zoom, and fit-to-board.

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


## Native browser imports

The hosted browser build bundles the existing parser modules and processes files locally in the browser (no board file upload). Current native import targets:

- XZZ `.pcb` (including the parser's supported XOR-obfuscated variant; uses the existing CryptoJS DES path where required).
- Landrex/TestLink encoded or plain `.brd` and TOPTEST BRD2.
- GenCAD 1.4 `.cad`.

Normalized board `.json` import remains available. Select one board file per import. Other native formats are not yet exposed in the hosted browser build. The viewer currently plots normalized component/pin positions and the board outline; full copper-track, via, and footprint-layer rendering remains a separate renderer milestone.


Latest renderer update: XZZ imports now retain copper line-segment geometry and the browser canvas draws those segments. Arc, via, pad and footprint rendering remains under active development.

## Integrated full-layer workspace

The main workbench now includes a **Full layer view** toggle in the top bar. It opens the retained XZZ layer renderer inside the same application workspace; **Board explorer** returns to the normalized component/net explorer. The full-layer renderer retains its own local file picker and currently accepts `.pcb` or ImHex JSON. The two views are integrated into one UI shell, but their import pipelines are not yet unified and `.obdata` companion-file selection is not yet available in the full-layer renderer.


## ImHex JSON routing in the main workbench

The main **Open board files** action now detects ImHex XZZPCB JSON by its `main_data_block` array and sends it directly to the integrated full-layer renderer. Normalized JSON continues to load in the component/net explorer. This avoids passing ImHex's raw block structure to the normalized-JSON loader. The renderer reports when the selected JSON contains no drawable SEGMENT, ARC, VIA or DATA records.


## Raw XZZ PCB goes to the ImHex layer renderer

The main **Open board files** action routes raw `.pcb` files directly through the existing `RawPCBParser` in the integrated full-layer renderer. It no longer sends XZZ `.pcb` files only through the normalized component/net parser. ImHex JSON exports (identified by `main_data_block`) also load in that same renderer. Normalized JSON and other supported formats retain their existing import path.
