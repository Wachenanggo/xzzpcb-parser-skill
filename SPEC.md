# iRepairLab BV — Product Specification

**Status:** Target specification  
**Product:** iRepairLab BV  
**Development branch:** `irepairlab-bv`  
**Production baseline:** `main` (protected from this development work)

## 1. Product vision

Build an independently maintained, browser-based boardview for electronics and motherboard repair. It should let a technician open a supported board file, inspect its physical layout and electrical connectivity, find components and nets quickly, and use trustworthy board data during fault isolation.

The application must be useful on desktop and iPad. A static client-side deployment is preferred where the parser and file sizes make that practical.

## 2. Product principles

1. **Correctness before feature count.** Never invent geometry, connectivity, component side, pin names, diode readings or voltages.
2. **Reuse the existing parser.** Extend or bundle the repository's adapters rather than creating parallel parser implementations.
3. **Format transparency.** Distinguish parsed, recognized-but-not-parsed, unsupported and invalid files.
4. **Progressive enhancement.** Missing optional data must not prevent inspection of the data that is present.
5. **Repair workflow first.** Optimize search, net tracing, pin inspection and board navigation for technicians.
6. **Touch-friendly.** Core interactions must work with mouse, touch and trackpad.
7. **Preserve compatibility.** Keep the existing XZZ legacy viewer functional until replacement behavior is proven by regression tests.

## 3. Users and primary workflows

### Primary user
An electronics repair technician who uses boardview data to locate components, identify nets, inspect pins and follow connections during diagnosis.

### Core workflows
- Open a board file and see its detected format and parse status.
- Navigate the board using pan, zoom and fit-to-board.
- Search for a component designator or net name.
- Select a component and inspect its known pins and connected nets.
- Select a net and identify its connected pins/components.
- Toggle available visual layers and isolate relevant geometry.
- Inspect stored diode/voltage reference values only when the source contains them.
- Use the viewer on a tablet without relying on hover-only controls.

## 4. Functional requirements

### P0 — Reliable board model loading
- Load normalized board JSON produced by `boardviewer/scripts/parse_board.js`.
- Validate required model structure and show actionable errors for malformed input.
- Handle optional or absent outline, side, diode, voltage, bounds and geometry gracefully.
- Provide component and net indexes with search.
- Display pin coordinates and known pin metadata.
- Support pan, zoom and fit-to-board.
- Do not silently reinterpret unknown coordinate units.

### P1 — Raw-file browser import
- Allow selecting a raw board file from the device.
- Detect format from file bytes, not the filename extension.
- Reuse the existing parser adapters and preserve their format-specific behavior.
- Clearly report recognized-but-not-parsed formats and parsing failures.
- Do not upload board files to a server unless a future, explicitly documented product decision requires it.
- A format is browser-supported only after end-to-end fixture tests pass.

### P2 — Board visualization
- Render board outline where available.
- Render geometry only when supplied by the parsed model: tracks/segments, arcs, vias, pads and other supported primitives.
- Provide layer visibility controls for layers actually present in the source.
- Make component and pin selection visible and unambiguous.
- Support top/bottom or side filtering only when the source provides reliable side metadata.
- Provide net highlighting and connected-object cross-highlighting.
- Maintain usable navigation on large boards.

### P2 — Repair-oriented inspection
- Search components, nets and pins.
- Selecting a component shows its designator, known position, side (if reliable), pins and connected nets.
- Selecting a net shows connected pins and their component references.
- Net tracing highlights available connected geometry and endpoints; it must not imply geometric continuity if the source only supplies net membership.
- Show diode/voltage references only when present in the input data, clearly labelled as stored references rather than live measurements.
- Preserve provenance and warnings from the parser.

### P3 — Future capabilities (not current commitments)
- Schematic-to-board cross-navigation.
- Measurement tools and coordinate readout.
- Repair notes, bookmarks and suspect-component annotations.
- Diagnostic workflow integration with iRepairLab repair tools.
- Optional project/workspace persistence.
These require separate design and security decisions before implementation.

## 5. Data and format requirements

The existing parser documents a normalized model with:
- `format`, `units`, `bounds`, `outline`, `components`, `pins`, `nets`, and `warnings`.
- Components: `ref`, `side`, `position`, `pinIds`, `bounds`.
- Pins: `id`, `componentRef`, `number`, `name`, `net`, `side`, `x`, `y`, optional `radius`, `diode`, `voltage`.
- Nets: `name`, `pinIds`.

See `DATA_MODEL.md` for the integration contract and unresolved schema details. The actual adapter output is authoritative where documentation is incomplete.

The repository's format guide distinguishes formats parsed by adapters from formats merely recognized. The browser application must preserve that distinction; see `FORMAT_SUPPORT.md`.

## 6. User experience requirements

- Keep the board canvas as the primary workspace.
- Keep search and component/net navigation quickly accessible.
- Provide clear selected-object details without obscuring the board.
- Avoid hover-only interactions; all essential controls must be touch accessible.
- Provide visible loading, empty, warning and error states.
- Do not label a file as supported until it has passed the browser-import definition of done.
- Maintain the existing dark workbench direction unless usability testing demonstrates a better approach.

## 7. Performance and reliability

- Do not block the UI thread with avoidable expensive rendering or parsing.
- Measure performance using representative small and large fixtures before choosing worker/canvas/SVG strategies.
- Avoid rendering hidden layers.
- Ensure zoom and pan remain responsive on iPad-class hardware.
- Handle large files and malformed files without crashing the whole interface.
- Record tested fixture sizes and browser/device results in the test report.

## 8. Privacy and security

- Prefer local browser processing for board files.
- Do not transmit uploaded board data or telemetry by default.
- Treat imported files as untrusted input; validate sizes, structures and parser boundaries.
- Avoid executing content from uploaded files as code or HTML.
- Document any future remote processing, storage or analytics before enabling it.

## 9. Accessibility and device support

- Core workflows must be usable with mouse and touch.
- Controls must have clear labels and adequate touch targets.
- Provide keyboard access for search, selection and navigation where practical.
- Test current desktop browsers and iPad Safari; report exact versions and limitations.

## 10. Acceptance criteria

A release candidate is acceptable only when:
1. Existing parser self-tests pass.
2. A representative normalized JSON fixture loads and its counts/fields match parser output.
3. Search and selection work for components and nets.
4. Coordinate orientation, bounds and outline behavior are verified against real fixture data.
5. Missing optional data produces a graceful partial view, not fabricated values.
6. Raw browser import is claimed only for formats that pass byte detection, adapter execution, model validation and viewer regression tests.
7. Rendering changes pass small- and large-board tests.
8. Touch navigation and file selection are tested on iPad Safari.
9. Deployment workflow succeeds and the deployed URL is verified before being called live.
10. `STATUS.md` records completed, incomplete and unverified work accurately.

## 11. Out of scope for the initial release

- Cloud-hosted file storage or user accounts.
- Server-side parsing as a default requirement.
- Automatic diagnosis or claims that a component is faulty based only on boardview connectivity.
- Fabricated board geometry or electrical reference values.
- Replacing the legacy XZZ renderer before feature parity and regression coverage.

## 12. Change control

Update this specification when product scope or acceptance criteria change. Record implementation progress in `STATUS.md`; implementation status must never be inferred from this target specification.
