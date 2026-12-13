# Boardviewer — portable XZZ PCB parser and AI-agent skill

A board-repair analysis skill and parser for **XZZ `.pcb` boardview files**.
It decrypts and parses supported files into structured component, pin, net,
coordinate, and source-provided reference-reading data. The output can be used
to trace rails, inspect connectivity, compare diode readings, and investigate
short-to-ground or open-line faults.

The workflow is packaged as Markdown instructions plus JavaScript tooling. It
was originally designed for Claude Skills, but the parser and instructions can
also be used by **OpenAI-based agents, Codex, ChatGPT agent workflows, and
other AI tools** that can access repository files and run Node.js. Compatibility
depends on the host's file access, execution, and artifact capabilities; this
repository does not require a Claude-only API.

## iRepairLab BV (browser app)

**iRepairLab BV** is a browser boardview workbench for electronics repair. It
runs entirely in the browser, and board files are read locally (nothing is
uploaded).

- **Main app** (site root): the BoardRipper engine rebranded as iRepairLab BV.
  It reads XZZ `.pcb`, BRD and other formats listed in `boardripper/`.
- **Legacy XZZ viewer** (`/legacy/`): the earlier iRepairLab viewer, built from
  `boardviewer/web/`. It reads XZZ `.pcb` and normalized JSON.
- **Source and license:** `boardripper/` is BoardRipper, AGPL-3.0, with
  iRepairLab BV changes listed in `boardripper/IREPAIRLAB_VENDOR.md`.
  Because the deployed app is public, its source must stay public.

### Build and deploy

The GitHub Pages workflow `.github/workflows/irepairlab-bv-pages.yml` runs on
pushes to `irepairlab-bv`. It builds the BoardRipper lite app, adds the legacy
viewer under `/legacy/`, and publishes the result. Pages must use
**GitHub Actions** as its source.

Local build of the main app:

```bash
cd boardripper/src/frontend
npm ci
npm run build:lite        # output: dist-lite/
```

### Tests

```bash
cd boardviewer/scripts && npm install
node formats/selftest.js                    # parser self-tests
cd ../..
python3 boardviewer/tests/browser_render_test.py [your.pcb]
```

`browser_render_test.py` builds the legacy viewer, opens it in headless Chrome
at desktop and iPad sizes, imports each fixture in `boardviewer/tests/fixtures/`
(plus any file you pass), and fails if the board is blank or not framed. The
fixtures are synthetic. Real board files are not stored in this repository.

### Status

- Verified: legacy viewer renders the synthetic XZZ fixtures; the BoardRipper
  lite build compiles and the root and `/legacy/` pages load with no errors.
- Not yet verified: the live Pages URL; BoardRipper and the legacy viewer on a
  real XZZ board; iPad Safari.
- Known gaps: translation files and code comments still say BoardRipper; the
  `BOARDRIPPER_TOKEN` environment name is unchanged.

## Features

- **XZZ `.pcb` parsing:** decrypts supported XZZ boardview files and extracts
  component designators, pins, net names, and board geometry.
- **Net and pin tracing:** lists the nets connected to a component or connector.
- **Reference readings:** reports voltage and diode readings only when stored
  in the source boardview.
- **Short/open-line investigation:** helps enumerate components on a suspect
  net and trace series elements.
- **Board visualization:** includes a browser-based full-board viewer and a
  workflow for focused net/component highlights.

## Compatibility with AI agents

### OpenAI / ChatGPT / Codex

- **Codex or another coding agent with repository access:** inspect
  `boardviewer/SKILL.md`, install the Node dependency, and run
  `boardviewer/scripts/parse_pcb.js` against the supplied file.
- **ChatGPT with GitHub access:** ask the agent to inspect this repository and
  follow `boardviewer/SKILL.md`. A GitHub connection allows repository
  inspection; it does not automatically install the skill or provide a
  JavaScript runtime.
- **ChatGPT with uploaded files:** provide the `.pcb` file and the skill
  instructions. Parsing requires an available Node.js execution environment.
  If code execution is unavailable, the agent must say so and should not claim
  to have parsed the binary file.

### Other AI agents

Any agent can follow the workflow if it can read Markdown, access the input
file, and run Node.js. For visual output it also needs a browser or an artifact
environment capable of serving local HTML/JavaScript. Use the host's own
documented skill format if one exists; otherwise provide `SKILL.md` as task
instructions and run the parser separately.

## How it works

The parser detects a board file by its **bytes**, not its extension (the same
principle TRACE Boardviewer uses), and dispatches to a per-format adapter that
produces one **normalized board model** (components, pins, nets, outline and
bounds, coordinates in millimetres). This makes the downstream diagnostic
workflow format-agnostic.

Supported XZZ files contain obfuscated/encrypted data; the JavaScript XZZ adapter
performs the XOR de-obfuscation and DES decryption (using the `crypto-js`
dependency), then extracts the structured board information.

### Supported input formats

- **Parsed into the board model:** XZZ PCB (`.pcb`, including XOR-obfuscated),
  BVR raw boardview (`BVRAW_FORMAT_1`/`_3`, the OpenBoardView/FlexBV format),
  BV2 text, Landrex/TestLink BRD (plain and encoded), TOPTEST BRD2, Honhan BDV, KiCad PCB (`.kicad_pcb`), EAGLE board XML, FZ (ASUS) / CAE (ASRock) with the published default keys, CST, Altium PcbDoc (binary and ASCII), GenCAD 1.4, IPC-D-356 test netlists (pads and nets only, no outline), and IPC-2581 rev B/C (parts, pins, nets, outline; no pad shapes).
- **Recognized and named, not yet parsed here:** Gerber, EasyEDA,
  and ODB++ archives. For these the tool names the format and points you to
  [TRACE Boardviewer](https://trace-boardviewer.github.io/), which reads them.
  New adapters register in `scripts/formats/` (one entry in `registry.js` plus a
  reader).

### Charging sequence

`node boardviewer/scripts/sequence_charging.js board.cad --adapter 19.5` prints
the charging working sequence for a board whose charger is a TI BQ24780S: each
step with its expected voltage (worked out from the board's resistor dividers,
the charger datasheet, or rail names), then a separate "what to measure" table
with probe points and likely suspects. Add `--json` for machine-readable output.
Tested on one real GenCAD board (Quanta-style laptop) and a synthetic board;
expected values are calculated, not measured.

There are three main paths:

1. **Multi-format parser:** `scripts/parse_board.js` detects the format and
   writes the normalized board model as JSON. This is the primary entry-point.
2. **XZZ raw parser:** `scripts/parse_pcb.js` converts an XZZ `.pcb` into its raw
   decoded JSON (`main_data_block` / `net_index_map` / `obdata`) for low-level
   work.
3. **Browser viewer:** `scripts/render_layers.html` loads a boardview or parsed
   JSON and displays board geometry, copper layers, parts, and nets.

## Requirements

- Node.js (tested workflow uses a Node.js runtime).
- npm.
- `crypto-js` (declared in `scripts/package.json`).
- For the browser viewer: a modern browser with JavaScript enabled.

## Quick start

From the repository root:

```bash
git clone https://github.com/Wachenanggo/xzzpcb-parser-skill
cd xzzpcb-parser-skill/boardviewer/scripts
npm install
node parse_board.js /path/to/board-file /path/to/parsed.board.json
```

The parser detects the format, prints it to standard error, and writes the
normalized board model to the output path. If the second argument is omitted it
streams JSON to standard output; progress messages go to standard error. Run
`node formats/selftest.js` to check detection and the BVR readers.

The normalized model includes:

- `format`, `units` (`"mm"`), `bounds`, and `outline` (the largest board-edge
  loop; `cutouts` counts the rest).
- `components`: `{ ref, side, position, pinIds, bounds }`.
- `pins`: `{ id, componentRef, number, name, net, side, x, y, radius?, diode?,
  voltage? }`, coordinates in millimetres.
- `nets`: `{ name, pinIds }`, sorted, with unconnected pads excluded.

For low-level XZZ work, `node parse_pcb.js board.pcb out.json` still emits the
raw decoded structure (`main_data_block` / `net_index_map` / `obdata.parts`).

### Open the browser viewer

Open `boardviewer/scripts/render_layers.html` in a modern browser and load a
supported `.pcb` file or the generated `parsed.pcb.json`. Depending on browser
security settings, local-file loading may require serving the folder through a
local HTTP server.

## Diagnostic workflow for an AI agent

1. Parse the supplied file and confirm the parser reports a nonzero number of
   parts and nets.
2. If parsing fails or returns zero parts/nets, report an unsupported,
   corrupt, or unrecognized variant. Do not guess the board contents.
3. Identify the target net, component, connector, or measured pin.
4. Enumerate connected components and pin numbers from the parsed JSON.
5. Compare user measurements with source-provided readings, when available.
6. Trace series components (resistors, inductors, ferrites, filters) where the
   connectivity data supports the path.
7. Present a text diagnosis first. Generate a focused board visualization only
   when the host can create and return a usable HTML/SVG artifact.

## Diagnostic and data-integrity rules

- **No fabricated readings:** diode/voltage values are present only when stored
  in the original boardview. Never fill missing values with typical values.
- **Reference values are not guarantees:** compare readings with a known-good
  board and the correct measurement conditions.
- **No reliable component-side flag:** parsed part data does not provide a
  dependable Top/Bottom side for each component. Do not claim a side unless
  supplied by the user or confirmed independently.
- **Coordinates:** the normalized model from `parse_board.js` is in millimetres
  (each adapter applies its format's verified scale — XZZ raw units are
  1/10000 mil). The low-level `parse_pcb.js` output is in raw XZZ units; do not
  label those millimetres.
- **Connectivity is not causation:** sharing a net does not prove which part
  caused a fault or the direction of signal flow.
- **Prioritization is heuristic:** capacitors, protection devices, ICs, and
  connectors can be listed as investigation candidates, not declared faulty
  solely from their presence on a net.
- **Protect source data:** treat uploaded board files as diagnostic inputs and
  do not modify the original file.

## Using with Circuit Sequencer

This parser is the input stage for
[the Circuit Sequencer skill](https://github.com/Wachenanggo/circuit-sequencer-skill-).
The typical pipeline is:

```text
XZZ .pcb → boardviewer parser → parsed.pcb.json
                                ↓
                    circuit-sequencer
                                ↓
       working sequence + checklist + verified diagram
```

## Installation as a skill

### Claude Skills / Claude Code

For Claude Code:

```bash
git clone https://github.com/Wachenanggo/xzzpcb-parser-skill
mkdir -p ~/.claude/skills
cp -r xzzpcb-parser-skill/boardviewer ~/.claude/skills/
```

For Claude's web app, follow the current Claude Skills upload instructions and
upload a ZIP containing the top-level `boardviewer/` directory.

### OpenAI and other hosts

Use the host's documented custom-skill, agent-instruction, or repository
context feature. If it has no skill installer, provide `boardviewer/SKILL.md`
to the agent and run the parser using a Node.js environment. GitHub repository
connection alone does not execute the parser or install files on the host.

## Repository layout

```text
boardviewer/
├── SKILL.md
├── scripts/                 parser, adapters, legacy renderer (render_layers.*)
├── web/                     legacy iRepairLab viewer, published at /legacy/
└── tests/                   synthetic XZZ fixtures and browser render test
boardripper/                 BoardRipper engine (AGPL-3.0), published at the site root
.github/workflows/           irepairlab-bv-pages.yml (GitHub Pages deploy)
```

## Credits

The decryption and binary parsing approach is based on the open-source
reverse-engineering work in
[slimeinacloak/XZZPCB-ImHex](https://github.com/slimeinacloak/XZZPCB-ImHex).

## Third-party: BoardRipper (AGPL-3.0)

`boardripper/` contains [BoardRipper](https://github.com/AlexeyInwerp/BoardRipper)
by Alexey Inwerp, licensed under the GNU AGPL-3.0. The iRepairLab BV main app is
built from it. Changed files, upstream commit, and AGPL obligations are listed in
`boardripper/IREPAIRLAB_VENDOR.md`. The original `LICENSE` and `THIRD_PARTY.md`
are kept in `boardripper/`.
