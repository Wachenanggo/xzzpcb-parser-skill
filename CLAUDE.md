# Claude Code Instructions — iRepairLab BV

You are joining an existing repository and continuing work on **iRepairLab BV**, an independent browser-based boardview application for electronics repair.

## Start here

1. Read `STATUS.md` completely.
2. Read `boardviewer/web/README.md`.
3. Inspect the current branch and working tree before editing.
4. Read the existing parser contract and relevant code:
   - `boardviewer/SKILL.md`
   - `boardviewer/scripts/parse_board.js`
   - `boardviewer/scripts/formats/detect.js`
   - `boardviewer/scripts/formats/registry.js`
   - The specific format adapters you plan to support.
   - `boardviewer/scripts/render_layers.js` and `render_layers.css` for legacy renderer behavior and visual conventions.
5. Confirm the active branch is `irepairlab-bv`. Do not work on `main`.

## Product direction

Build **iRepairLab BV**, not a rebrand of another hosted viewer. The goal is an independently maintained, self-hostable browser boardview with repair-oriented workflows:
- Open supported boardview files.
- Inspect board geometry, layers, components, pads and nets.
- Search components and nets.
- Trace connected nets and highlight relevant copper.
- Inspect stored diode/voltage references when the source file actually contains them.
- Work smoothly on desktop and iPad touch screens.
- Remain deployable as a static web application where practical.

## Important existing architecture

The repository already has a multi-format Node.js parser:
- Entry point: `boardviewer/scripts/parse_board.js`.
- Format detection: `boardviewer/scripts/formats/detect.js`.
- Adapter registry: `boardviewer/scripts/formats/registry.js`.
- Individual adapters: `boardviewer/scripts/formats/`.
- Output: normalized board JSON with `format`, `units`, `bounds`, `outline`, `components`, `pins`, `nets`, and `warnings`.

The current legacy viewer:
- `boardviewer/scripts/render_layers.html`
- `boardviewer/scripts/render_layers.js`
- `boardviewer/scripts/render_layers.css`

It is XZZ/raw-structure oriented and consumes `main_data_block`. It is not a normalized-model renderer. Do not assume its data structures match the adapter output.

The new browser application currently lives in `boardviewer/web/`:
- `index.html`
- `styles.css`
- `app.js`
- `README.md`

The current milestone imports normalized JSON only. It does not yet parse raw board files directly in the browser.

## Immediate task

Continue from the actual code, not from this description alone.

1. Inspect `boardviewer/web/app.js` and run syntax checks.
2. Inspect representative outputs from the adapters and compare their actual field shapes with the viewer's assumptions.
3. Add or improve tests for normalized-model loading and rendering.
4. Verify bounds, coordinate orientation, outline point format, component positions, pin positions, and net membership.
5. Identify the smallest reliable path to browser-compatible raw-file parsing. Prefer bundling/reusing existing adapters over rewriting or duplicating them.
6. Keep the app usable when a format lacks outline, side, diode, voltage, or other optional data.
7. Update `STATUS.md` after each meaningful milestone, including what was tested and what remains unverified.

## Non-negotiable engineering rules

- Use the exact product name **iRepairLab BV** in new UI, documentation and user-facing strings.
- Work on `irepairlab-bv`; leave `main` untouched.
- Preserve the existing multi-format parser and legacy XZZ viewer unless changes are necessary and covered by regression tests.
- Detect file formats by bytes, never by extension alone.
- Do not fabricate board geometry, component side, pin names, diode readings, voltage values or net connectivity.
- Distinguish parsed formats from recognized-but-not-parsed formats.
- Avoid placeholder claims such as “all formats supported” unless verified end-to-end.
- Prefer small commits and test each meaningful change.
- Do not add dependencies without checking compatibility, licensing, bundle size and browser support.
- Do not add extra branches or restructure the repository without a clear reason.

## Definition of done for browser raw-file import

A format is not browser-supported merely because the Node parser supports it. It is complete only when:
1. The raw file can be selected in the browser.
2. Detection uses the file bytes.
3. The matching adapter runs in the browser without server-side Node APIs.
4. A normalized model is produced.
5. Components, pins and nets are represented correctly.
6. The viewer displays the board and supports selection/search.
7. At least one representative fixture passes automated regression tests.
8. Errors and unsupported cases are reported accurately.

## Validation and reporting

Before claiming completion:
- Run the relevant unit/self-tests and JavaScript syntax checks.
- Test with representative fixtures for each format changed.
- Test on a small and a large board when renderer behavior changes.
- Test touch interactions and file import on iPad Safari where possible.
- Report exact commands run, pass/fail results, and any environment limitation.
- Update `STATUS.md` with factual progress.

When starting a session, summarize the current state and propose the next concrete engineering step. Do not ask the user to repeat repository context already documented here.
