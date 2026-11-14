# Boardviewer Skill for Claude (`boardviewer`)

A Claude Skill that decrypts and parses XZZ (`.pcb`) boardview files directly inside Claude to help technicians trace power rails, compare diode readings, and locate short-to-ground components.

## Features
- **XZZ (`.pcb`) Decryption & Parsing:** Extracts component coordinates, pinouts, netlists, and reference diode values.
- **Short-to-Ground Isolation:** Automatically groups connected components by failure priority (capacitors first, followed by diodes, ICs, and connectors) with Top/Bottom board locations.
- **Diode Mode Comparison:** Compares your multimeter readings against stored boardview diode values and traces series filters or resistors.
- **Mobile & iPad Friendly:** Generates lightweight, zoomed-in SVG board highlights that render smoothly on the Claude iPad app.

## How it works
XZZ `.pcb` files are obfuscated: the file is scrambled with a simple XOR pass
(every byte flipped against a one-byte key) and the component blocks are then
encrypted with DES (an older block cipher). The parsing engine in this repo is
written in **JavaScript**, not Python — it undoes the XOR, runs the DES
decryption (using the `crypto-js` library), and reads the decrypted blocks into
structured data: component designators, pins, net names and stored reference
diode readings.

There are two ways to run that engine:
- **Headless (what the skill uses):** `scripts/parse_pcb.js` runs under Node.js
  in Claude's code-execution sandbox and turns a `.pcb` into JSON.
- **Browser viewer:** `scripts/render_layers.html` opens a `.pcb` (or the JSON)
  and draws the full board with a layer toggle and a part/net browser.

## Requirements
- **Node.js** (for the headless parser) — Claude's code-execution sandbox has this.
- **`crypto-js`** — the DES library, installed on first run with
  `npm install crypto-js`. The skill does this for you.

## Installation

### Option 1: Claude Web & iPad App (ZIP Upload)
1. Clone or download this repository, then zip the **`boardviewer/`** folder so the
   archive contains `boardviewer/SKILL.md` at its root:
   ```bash
   git clone https://github.com/Wachenanggo/xzzpcb-parser-skill
   cd xzzpcb-parser-skill
   zip -r boardviewer.zip boardviewer
   ```
2. Open [claude.ai](https://claude.ai) and ensure **Code execution and file creation** is enabled under **Settings → Capabilities**.
3. Go to **Customize → Skills** (or **Plugins → Skills**), click **+ → Upload a skill**, and select `boardviewer.zip`.

### Option 2: Claude Code (CLI)
Clone this repository and copy the `boardviewer/` folder into your personal or project skills directory:
```bash
git clone https://github.com/Wachenanggo/xzzpcb-parser-skill
cp -r xzzpcb-parser-skill/boardviewer ~/.claude/skills/
```

## How to Use
1. Start a new chat in Claude (Web, Desktop, or iPad app).
2. Attach your **`.pcb`** boardview file.
3. Ask a diagnostic question—or type `/boardviewer`—such as:
   - *"PPVDD_MAIN is shorted to ground (0.002V). List all connected capacitors on the top and bottom layers."*
   - *"Pin 4 of J3001 reads OL. Compare it to the boardview diode value and trace any series components."*
   - *"List all power rails connected to U2700 with their reference diode values."*

## Repository contents
```
boardviewer/
├── SKILL.md                     # the skill: diagnostic workflow Claude follows
└── scripts/
    ├── parse_pcb.js             # headless entry-point: .pcb -> structured JSON (Node)
    ├── raw_parser.js            # XOR de-obfuscation + DES decryption, top-level parse
    ├── part_data_parser.js      # decodes the part/pad/pin blocks
    ├── obdata_parser.js         # adds net names + diode/voltage readings
    ├── render_layers.html       # browser board viewer (loads the three parsers)
    ├── render_layers.css        # viewer styling
    ├── render_layers.js         # viewer rendering + interaction
    └── package.json             # declares the crypto-js dependency
```
Note: the parsing logic is JavaScript. Earlier instructions referred to Python
scripts (`XZZPCB_Decrypt.py`, `obdata.py`) from the upstream project — those are
not part of this skill and are not needed.

## Credits
The decryption and binary parsing logic is a port of the open-source reverse engineering work in [slimeinacloak/XZZPCB-ImHex](https://github.com/slimeinacloak/XZZPCB-ImHex) (with contributions from Paul Daniels, Muerto, and Sean Johnson).
