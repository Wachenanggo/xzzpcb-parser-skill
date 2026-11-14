# Boardviewer Skill for Claude (`boardviewer`)

A Claude Skill that decrypts and parses XZZ (`.pcb`) boardview files directly inside Claude to help technicians trace power rails, compare diode readings, and locate short-to-ground components.

## Features
- **XZZ (`.pcb`) Decryption & Parsing:** Extracts component coordinates, pinouts, netlists, and reference diode values.
- **Short-to-Ground Isolation:** Automatically groups connected components by failure priority (capacitors first, followed by diodes, ICs, and connectors) with Top/Bottom board locations.
- **Diode Mode Comparison:** Compares your multimeter readings against stored boardview diode values and traces series filters or resistors.
- **Mobile & iPad Friendly:** Generates lightweight, zoomed-in SVG board highlights that render smoothly on the Claude iPad app.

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

## Credits
The decryption and binary parsing logic is powered by the open-source reverse engineering work in [slimeinacloak/XZZPCB-ImHex](https://github.com/slimeinacloak/XZZPCB-ImHex) (with contributions from Paul Daniels, Muerto, and Sean Johnson).
