# iRepairLab BV — Normalized Board Data Model

## 1. Purpose

This document describes the parser-to-viewer integration contract. It is based on the documented output of `boardviewer/scripts/parse_board.js` and `boardviewer/SKILL.md`.

The actual output of each adapter and representative fixtures remain authoritative. Where a detail is not documented or may vary by format, it is marked for verification rather than guessed.

## 2. Top-level model

The documented model contains:

| Field | Meaning | Status |
|---|---|---|
| `format` | Detected/parsed source format identifier or name | Documented |
| `units` | Coordinate units; documented normalized value is `mm` | Documented |
| `bounds` | Board/model extents | Present; exact object shape requires fixture verification |
| `outline` | Board outline points/loops | Present; exact point and loop structure requires fixture verification |
| `components` | Component records | Documented |
| `pins` | Pin/pad records | Documented |
| `nets` | Net records | Documented |
| `warnings` | Parser warnings and limitations | Documented |

## 3. Component record

Documented fields:

| Field | Meaning |
|---|---|
| `ref` | Component reference/designator |
| `side` | Side value when the adapter can provide it reliably |
| `position` | Component position |
| `pinIds` | IDs of pins belonging to this component |
| `bounds` | Component bounds, when available |

Do not assume every adapter supplies a reliable `side`, complete `bounds`, or the same position representation. Verify actual output before relying on these fields in rendering or filtering.

## 4. Pin record

Documented fields:

| Field | Meaning |
|---|---|
| `id` | Pin identifier |
| `componentRef` | Owning component reference |
| `number` | Pin number/identifier, if supplied |
| `name` | Pin name, if supplied |
| `net` | Associated net name, if connected and known |
| `side` | Side metadata, when available |
| `x`, `y` | Pin coordinates; normalized coordinates are documented in millimetres |
| `radius` | Optional display/geometry value |
| `diode` | Optional stored diode reference |
| `voltage` | Optional stored voltage reference |

Diode and voltage fields are source references, not live measurements. Missing values must remain missing.

## 5. Net record

Documented fields:

| Field | Meaning |
|---|---|
| `name` | Net name |
| `pinIds` | IDs of pins associated with the net |

Unconnected pads may be excluded from the net list. Do not infer connectivity from proximity or visual overlap.

## 6. Geometry and outline

The normalized model documentation confirms an `outline` and `bounds`, but does not fully specify all geometry primitive schemas in the material inspected for this document.

Before implementing generalized tracks/arcs/vias rendering:
1. Inspect each adapter's returned geometry fields.
2. Capture representative fixtures.
3. Document primitive types, coordinate units, layer identifiers, widths, radii and arc conventions.
4. Define a versioned schema if a consistent cross-format geometry contract is needed.
5. Preserve source-specific metadata where normalization would otherwise lose information.

Do not invent a universal geometry shape until adapters and fixtures prove it.

## 7. Validation rules

A model validator should:
- Confirm the top-level object and required arrays exist.
- Check that component references and pin IDs are usable and non-ambiguous.
- Check that net pin references resolve where expected.
- Check numeric coordinates are finite.
- Check units are known before applying scale conversions.
- Treat optional metadata as optional.
- Preserve warnings and report malformed/incomplete data clearly.
- Avoid silently dropping unknown fields that may contain useful source information.

## 8. Schema versioning proposal

A future explicit `schemaVersion` field is recommended before making breaking changes to the normalized model. It is not currently documented as present, so consumers must not assume it exists.

For a schema change:
1. Document the change here.
2. Update adapters and fixtures.
3. Add compatibility handling in the web app.
4. Test old and new fixture versions.
5. Update `STATUS.md` and release notes.

## 9. Required fixture audit

For each supported adapter, record:
- Input fixture name and format.
- Parser version/commit.
- Component, pin and net counts.
- Bounds and outline availability.
- Geometry primitive availability.
- Side metadata reliability.
- Diode/voltage metadata availability.
- Warnings and known omissions.

This audit is required before claiming consistent rendering or feature support across formats.
