# iRepairLab BV — boardview parser, repair skill and browser app

Tools for board-level electronics repair:

1. **boardviewer skill** (`boardviewer/`) — parses boardview files (XZZ `.pcb` and
   others) into components, pins, nets and reference readings, with step-by-step
   instructions an AI assistant follows to trace shorts, open lines and rails.
   Works as a Claude Skill and as instructions for ChatGPT, Codex or other agents.
2. **iRepairLab BV** — a browser boardview app (BoardRipper engine, rebranded).
   Board files are opened locally in the browser; nothing is uploaded.

```text
boardviewer/            the skill: SKILL.md + scripts/ (parsers, charging sequence, XZZ renderer)
boardripper/            iRepairLab BV app source (BoardRipper, AGPL-3.0), published at /
legacy-viewer/          earlier iRepairLab XZZ viewer, published at /legacy/
tests/                  synthetic XZZ fixtures + browser render test
AGENTS.md               instructions for AI agents (CLAUDE.md points here)
STATUS.md               what works, what is verified, what is open
.github/workflows/      GitHub Pages deploy
```

---

## Use the skill

### In Claude (Skills)

- **Claude app:** build `boardviewer.skill` (see [Packaging the skill](#packaging-the-skill))
  and upload it in Claude's Skills settings.
- **Claude Code:**

  ```bash
  git clone -b irepairlab-bv https://github.com/Wachenanggo/xzzpcb-parser-skill
  mkdir -p ~/.claude/skills
  cp -r xzzpcb-parser-skill/boardviewer ~/.claude/skills/
  ```

Then upload a board file and ask, for example: "PP3V3_MAIN is shorted to ground — what should I check?"

### In ChatGPT, Codex and other agents

- **With repository access (Codex, ChatGPT with GitHub):** ask the agent to read
  `AGENTS.md` and follow `boardviewer/SKILL.md`.
- **Without repository access:** upload the `boardviewer.skill` zip (or the
  `boardviewer/` folder) together with your board file, and paste the contents of
  `AGENTS.md` (section A) as custom instructions.
- **Code execution is required to parse a board.** The parsers are Node.js. If
  the agent cannot run code, it must say so and must not claim to have read the
  file.

### What the skill does

- Detects the format from the file's **bytes**, not its extension.
- Produces one normalized model (millimetres):
  `components {ref, side, position, pinIds, bounds}`,
  `pins {id, componentRef, number, name, net, side, x, y, radius?, diode?, voltage?}`,
  `nets {name, pinIds}`, plus `format`, `units`, `bounds`, `outline`, `warnings`.
- **Parsed formats:** XZZ PCB (`.pcb`, incl. XOR-obfuscated), BVR (`BVRAW_FORMAT_1`/`_3`),
  BV2, Landrex/TestLink BRD (plain and encoded), TOPTEST BRD2, Honhan BDV, KiCad
  (`.kicad_pcb`), EAGLE XML, FZ (ASUS) / CAE (ASRock) with published default keys,
  CST, Altium PcbDoc, GenCAD 1.4, IPC-D-356 (pads and nets only), IPC-2581 rev B/C.
- **Recognized, not parsed:** Gerber, EasyEDA, ODB++ — the tool names them and
  points to [TRACE Boardviewer](https://trace-boardviewer.github.io/).
- **Charging sequence** for TI BQ24780S boards: every step with its expected
  voltage (calculated, not measured), plus a separate what-to-measure checklist.

### Run the parser yourself

```bash
cd boardviewer/scripts
npm install
node parse_board.js /path/to/board-file parsed.board.json   # normalized model
node parse_pcb.js board.pcb raw.json                         # raw XZZ structure (raw units)
node sequence_charging.js board.cad --adapter 19.5           # charging sequence
node formats/selftest.js                                     # self-tests
```

### Data rules

Diode and voltage readings appear only when stored in the source file. XZZ has no
reliable per-part Top/Bottom side. Sharing a net does not prove a part is faulty.
Full rules: `AGENTS.md` (section A) and `boardviewer/SKILL.md`.

### Companion skill

[Circuit Sequencer](https://github.com/Wachenanggo/circuit-sequencer-skill-) takes this
parser's output and builds working-sequence block diagrams.

### Packaging the skill

```bash
zip -r boardviewer.skill boardviewer -x 'boardviewer/scripts/node_modules/*'
```

---

## iRepairLab BV (browser app)

- **Main app** (site root): BoardRipper engine with iRepairLab BV names. Reads XZZ
  `.pcb`, BRD, BVR, FZ, TVW, Altium, KiCad, EAGLE and more, with PDF schematics,
  multi-layer view and net highlighting.
- **Legacy viewer** (`/legacy/`): the earlier XZZ-only viewer with a component/net
  explorer and a full-layer renderer.

**Deploy:** `.github/workflows/irepairlab-bv-pages.yml` runs on every push to
`irepairlab-bv`. In the repository's Settings → Pages, the source must be
**GitHub Actions**. The site is `https://wachenanggo.github.io/xzzpcb-parser-skill/`.

**Build the main app locally:**

```bash
cd boardripper/src/frontend
npm ci
npm run build:lite      # output: dist-lite/
```

**Tests:**

```bash
node boardviewer/scripts/formats/selftest.js
python3 tests/browser_render_test.py [your-real-board.pcb]
```

The browser test opens the legacy viewer in headless Chrome at desktop and iPad
sizes and fails if a board is blank or not framed. Fixtures are synthetic; real
board files are not stored here.

---

## Licenses and credits

- `boardripper/` is [BoardRipper](https://github.com/AlexeyInwerp/BoardRipper) by
  Alexey Inwerp, **GNU AGPL-3.0**. Changes and removed files are listed in
  `boardripper/IREPAIRLAB_VENDOR.md`; the original `LICENSE` and `THIRD_PARTY.md`
  are kept. Because the app is public, this repository must stay public.
- XZZ decryption and parsing are based on
  [slimeinacloak/XZZPCB-ImHex](https://github.com/slimeinacloak/XZZPCB-ImHex).
- The rest of this repository has no license file yet.
