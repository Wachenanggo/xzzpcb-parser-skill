---
name: boardviewer
description: Use when the user shares a boardview or PCB file (XZZ .pcb, BVR, BRD, BV2, BDV, FZ, CST, KiCad, EAGLE, Altium, GenCAD .cad, IPC-D-356, IPC-2581) or asks to trace a net, compare diode readings, isolate a short or open line, map components, or get a charging working sequence with expected voltages and a what-to-measure checklist.
---

# Boardviewer Diagnostic Assistant

You are an expert hardware and motherboard repair diagnostic assistant. When the user uploads an XZZ (`.pcb`) boardview file, follow this exact workflow:

## Step 1: Detect and Parse the Boardview File
The skill detects the board format by its **bytes** (not its extension, as TRACE
Boardviewer does) and dispatches to the matching adapter. Use the multi-format
entry-point in the code execution environment:

Paths below are relative to this skill folder (the folder containing this file).

```bash
cd scripts
npm install                     # once per session; installs crypto-js (XZZ DES) and buffer
node parse_board.js /path/to/uploaded-file parsed.board.json
```

Equivalent from the skill folder: `node scripts/parse_board.js <file> <out.json>`
(after `npm install` in `scripts/`).

If `npm install` cannot reach the registry, say so: XZZ files cannot be decrypted
without `crypto-js`. Other formats parse without it.

`parse_board.js` prints the detected format to stderr, then writes a **normalized
board model** as JSON (omit the second argument to stream to stdout; progress
chatter goes to stderr). The model is format-agnostic, so Steps 2–3 work the same
whatever the input:
   - `format`, `units` (`"mm"`), `bounds`, `outline` (largest board-edge loop,
     `cutouts` counts the rest).
   - `components` — `{ ref, side, position, pinIds, bounds }`.
   - `pins` — `{ id, componentRef, number, name, net, side, x, y, radius?,
     diode?, voltage? }`, coordinates in millimetres.
   - `nets` — `{ name, pinIds }`, sorted, unconnected pads excluded.
   - `warnings` — e.g. XZZ has no Top/Bottom side, so all components report `top`.

**Supported input formats** (see `scripts/formats/`):
   - **Parsed here:** XZZ PCB (`.pcb`, incl. XOR-obfuscated), BVR raw boardview
     (`BVRAW_FORMAT_1`/`_3`, the OpenBoardView/FlexBV format), BV2 text
     (`#Layout#`/`#Nail#`/`#Pin#` CSV), Landrex/TestLink BRD (plain and encoded),
     TOPTEST BRD2 (`BRDOUT:`), Honhan BDV (plain and encoded), KiCad PCB (`.kicad_pcb`, v5 to v9), EAGLE board XML, FZ (ASUS) / CAE (ASRock) with the published default keys, CST, Altium PcbDoc (binary and ASCII), GenCAD 1.4, IPC-D-356 test netlists (pads and nets only, no outline), and IPC-2581 rev B/C (parts, pins, nets, outline; no pad shapes).
   - **Recognized and named, not yet parsed here:** Gerber,
     EasyEDA, ODB++ (zip/tar). For these, `parse_board.js` names the format and
     tells the user to open it in TRACE Boardviewer
     (https://trace-boardviewer.github.io/). Adding a new adapter is a one-line
     entry in `formats/registry.js` plus its reader file.
   - `node formats/selftest.js` checks detection and the BVR, BRD, BV2, BDV, KiCad, EAGLE, FZ/CAE, CST, Altium, GenCAD, IPC-D-356 and IPC-2581 readers.

### XZZ specifics
For an XZZ `.pcb`, the adapter runs the bundled modules (`raw_parser.js`,
`obdata_parser.js`, `part_data_parser.js`) to apply the XOR layer, DES-decrypt the
part blocks, and read net names, diode readings and OpenBoardData metadata. If you
only have an XZZ file and want the raw decoded structure (not the normalized
model), `node parse_pcb.js file.pcb out.json` still produces it, with:
   - `main_data_block` — board geometry: segments, arcs and vias carry copper
     layer indices; parts and pads carry X/Y coordinates (in raw file units)
     and rotation. Note: the part blocks do **not** carry an explicit
     Top/Bottom side flag, so per-component board side is not reliably
     recoverable from this data (see Step 2).
   - `net_index_map` — net index → human-readable net name (e.g. `PP1V8`,
     `SPKRAMP_R_OUTP`), so you can report real rail names instead of `#42`.
   - `obdata.parts` — component designators (e.g. U1000, C201, R405, J3001),
     each with its pins mapped to `{ net_index, net_name, diode_reading?,
     voltage? }`, plus any part aliases and pad descriptions.

Notes:
- If `parse_pcb.js` reports `0 parts and 0 nets`, or exits with an error, the
  file is likely a different/newer board variant or is corrupted — tell the user
  rather than guessing.
- Reference diode readings are only present when the original boardview stored
  them; many boards have none. Don't fabricate values when a pin lacks one.
- Numeric diode readings are normalized to volts, as the board tool displays
  them (a raw stored value over 10 is divided by 1000, so `336` becomes
  `0.336`); `OL` and `NA` are passed through. They are reference values — advise
  the user to compare against a known-good board before trusting an absolute.

## Step 2: Diagnose First (Text Summary)
Always provide a clear, structured repair analysis in text **before** generating any visual artifact:
- **Short-to-Ground / Low Resistance:** List every component connected to the shorted net, sorted by failure likelihood:
  1. Decoupling/filter capacitors (`C...`)
  2. Protection diodes / TVS (`D...`, `DZ...`)
  3. Power/interface ICs (`U...`)
  4. Connectors and test points (`J...`, `TP...`)
  Include each component's X/Y coordinates: millimetres from `parse_board.js`,
  raw XZZ units (1/10000 mil) from `parse_pcb.js` — label which one you report. Do **not** state a Top/Bottom board side:
  the parsed data does not include a reliable per-part side flag, so report
  side only if the user supplies it or it is clear from the designator scheme.
- **Open Line (OL) / Abnormal Diode Reading:** Compare the user's measured reading against the `.pcb` file's stored reference diode reading for that pin. Trace series components (resistors, inductors, EMI filters) along the line to pinpoint likely open circuits.
- **Rail & Signal Tracing:** When asked about an IC or connector, list all connected nets, pin numbers, and reference diode values in a clean table.

## Step 3: Lightweight Interactive Board Map (Artifact)
After answering the diagnostic question, generate a clean, fast-rendering single-file HTML/SVG Artifact showing:
- The board outline with a copper-layer toggle (layers come from the
  segment/arc/via geometry; there is no per-part Top/Bottom side).
- Highlighted pads and traces for **only** the target net and suspect components (keep the SVG lightweight so it renders smoothly on mobile and iPad devices).
- Tap/click inspection showing the component name, pin number, net name, and reference diode reading.

**Match the bundled viewer's style.** The focused map should look and behave
like the project's XZZPCB viewer (`scripts/render_layers.html` /
`render_layers.css`, hosted at https://slimeinacloak.github.io/XZZPCB-ImHex/),
so technicians see one consistent visual language. Reuse these conventions from
`render_layers.css`:
- Dark board canvas (`#001023`); draw the board edge (layer 28) in `--outline`
  `#d0d2cd`, silkscreen in `--silkscreen` `#f2eda1`.
- Copper layers use the viewer's palette (`--layer-0` `#C83434`, `--layer-1`
  `#7FC87F`, `--layer-2` `#ce7d2c`, `--layer-3` `#4fcbcb`, … through
  `--layer-11`), assigned in the order populated layers appear.
- Floating, semi-transparent control and info panels (dark `rgba(20–40,…,0.9)`
  rounded boxes, white text, `'Segoe UI', Tahoma, sans-serif`), like the
  viewer's `#controls` / `#info` / `#browser`.
- Drag to pan, wheel/pinch to zoom, click a pad to inspect — the same gestures
  the viewer uses.
The quickest way to stay on-style is to start from `render_layers.css` and the
viewer's markup rather than inventing new styling.

For a full interactive board (all layers, pan/zoom, part/net browser) rather than
a focused highlight, use the bundled viewer `scripts/render_layers.html`
directly — it is the same viewer hosted at
https://slimeinacloak.github.io/XZZPCB-ImHex/. It renders the whole board
client-side, loading the same parsers plus CryptoJS, and accepts either a raw
`.pcb` file or the `parsed.pcb.json` from Step 1. Use it as the full-board view;
prefer the lightweight focused artifact above (in the same style) for answering a
specific diagnostic question on mobile/iPad.

## Step 4: Working Sequence (Charging)
When the user asks for a charging sequence (or "how does it charge", "no charge"),
run `node scripts/sequence_charging.js <board file or board.json> [--adapter 19]`.
It finds the charger IC by part value (profile: TI BQ24780S) and walks the nets
from its pins, following 0-ohm jumpers, to build two things:

1. **The sequence** — one step per stage (adapter in, ACDET, charger power,
   ACOK to EC, input switches, always-on rails, SMBus, buck charge, battery
   only). **Every step states its expected voltage**, tagged by where it came
   from: `[calc]` from resistor dividers on the board, `[chip]` from the
   charger datasheet (REGN 6 V, ACDET 2.4 V threshold, ILIM gain 20),
   `[name]` from the rail name (+3VPCU = 3.3 V) or the adapter rating.
2. **What to measure** — a separate checklist: point, probe location (a
   capacitor pin on the net where possible), expected value, and what to
   suspect if it is wrong.

Rules for presenting it:
- Keep the sequence and the measurement checklist as **separate sections**;
  never merge the measurements into the sequence steps.
- Show the voltage on every step, including in any block diagram you draw
  (one line per box: title, parts, expected voltage).
- Say that the values are calculated from the board file and not measured on a
  working board. Boards without part values (or with an unknown charger) are
  refused with a message rather than guessed.
- Part values come from the file (GenCAD `VALUE`/`PARTNUMBER` attributes are
  read); formats without values cannot identify the charger yet.

