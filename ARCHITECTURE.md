# iRepairLab BV — Architecture

## 1. Architecture goals

- Reuse the existing multi-format parser and its adapters.
- Keep a stable normalized board-model boundary between parsing and presentation.
- Separate parsing, model validation, rendering, navigation and repair-oriented inspection.
- Preserve the legacy XZZ viewer until the replacement is validated.
- Keep the web app deployable as a static site where feasible.

## 2. Existing repository architecture

### Parser path

`boardviewer/scripts/parse_board.js` is the current Node.js entry point. It:
1. Reads the input file as bytes.
2. Calls `formats/detect.js` for byte-based format detection.
3. Uses `formats/registry.js` to select an adapter.
4. Calls the adapter's `parse(bytes)` function.
5. Emits a normalized JSON board model.

The registry currently wires adapters for XZZ, BVR, BRD, BV2, BDV, KiCad, EAGLE, FZ/CAE, CST, Altium, GenCAD, IPC-D-356 and IPC-2581. The authoritative list and distinctions are maintained in `boardviewer/SKILL.md` and `FORMAT_SUPPORT.md`.

### Existing viewers

- `boardviewer/scripts/render_layers.html`, `render_layers.js` and `render_layers.css` form the legacy XZZ/raw-structure viewer. It consumes XZZ-specific `main_data_block` data.
- `boardviewer/web/index.html`, `styles.css` and `app.js` form the newer browser application. The current milestone loads normalized JSON and provides component/net exploration, pin plotting, selection details and basic pan/zoom.

These viewers do not share an identical input contract. Do not connect the normalized model directly to the legacy renderer without an explicit adapter and tests.

## 3. Target logical architecture

```text
Raw board file
    |
    v
Byte-based format detection
    |
    v
Existing format adapter(s)
    |
    v
Normalized board model
    |
    v
Model validation / compatibility layer
    |
    +-------------------+
    |                   |
    v                   v
Board renderer      Search/index services
    |                   |
    +---------+---------+
              |
              v
      Selection / inspection UI
              |
              v
      Repair-oriented workflows
```

## 4. Proposed module responsibilities

These are logical responsibilities, not a claim that all directories/modules already exist.

| Module | Responsibility |
|---|---|
| Parser bridge | Invoke/reuse existing adapters; isolate Node-specific APIs or provide browser-compatible equivalents |
| Format detector | Detect from bytes; preserve supported/recognized/unsupported distinctions |
| Model validator | Validate required fields, units, coordinate ranges and references |
| Model adapter | Normalize version differences without mutating parser truth |
| Renderer | Draw only geometry present in the model |
| Layer manager | Track visibility and selection of available layers |
| Search/index | Index component references, net names, pin numbers and names |
| Selection model | Maintain selected component, pin or net |
| Analysis services | Derive connectivity views from explicit net membership and geometry |
| UI | Present board, search, navigation, warnings and details |

## 5. Browser parser strategy

The existing parser uses CommonJS and Node.js facilities, including filesystem access in the CLI entry point. The browser application must not simply import the CLI entry point unchanged.

Preferred approach:
1. Inspect each adapter and its transitive dependencies.
2. Separate pure byte-to-model adapter logic from filesystem/CLI concerns.
3. Add a browser entry point or bundling layer that accepts an in-memory `Uint8Array`.
4. Reuse the same detection and adapter registry wherever possible.
5. Provide browser-compatible replacements only for required APIs, with tests.
6. Keep XZZ decryption behavior and dependencies intact; check license, browser compatibility and bundle size.
7. Use a Web Worker if profiling shows parsing blocks interaction.
8. Compare browser output with Node parser output for the same fixtures.

Do not fork or duplicate format parsers merely to make the browser build work.

## 6. Normalized model boundary

The parser output is the source of truth. The renderer consumes a validated model and must tolerate missing optional fields. Do not infer a component side, layer, pin number, diode reading, voltage or physical connection when it is absent.

See `DATA_MODEL.md` for the current documented fields and questions that require fixture-based verification.

## 7. Rendering strategy

Choose Canvas, SVG or a hybrid only after inspecting actual geometry availability and profiling representative boards. The renderer should:
- Transform model coordinates consistently using declared units and bounds.
- Render board outline and geometry only when available.
- Support efficient pan/zoom and hit testing.
- Avoid drawing invisible layers.
- Keep selection/highlight overlays separate from base geometry.
- Provide touch and pointer interaction.
- Avoid assuming every format provides tracks, arcs, pad shapes or side metadata.

## 8. Deployment architecture

The current Pages workflow publishes `boardviewer/web`. The current web app is a static normalized-JSON viewer. Raw-file import and full geometry support are separate milestones. Do not advertise a live deployment until the workflow has succeeded and the URL has been checked.

## 9. Architectural guardrails

- Do not modify `main` during feature development.
- Work on `irepairlab-bv` unless explicitly directed otherwise.
- Preserve the legacy XZZ viewer.
- Keep parser adapters authoritative; no parallel parser logic.
- Use byte-based detection.
- Keep parser warnings and provenance visible.
- Add regression fixtures before changing parser semantics or normalized fields.
- Record schema changes and migration behavior before introducing breaking changes.
