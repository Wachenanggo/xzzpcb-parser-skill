# iRepairLab BV — Test Plan

## 1. Goals

Prove that parser output is preserved correctly by the browser viewer, that rendering and navigation are reliable, and that unsupported or incomplete data is reported honestly.

## 2. Existing test entry points

The repository's `boardviewer/SKILL.md` documents this parser self-test command:

```bash
cd boardviewer/scripts
node formats/selftest.js
```

Run it before and after parser changes. Record the actual output and exit status; do not infer a pass from the presence of the test file.

## 3. Test layers

### A. Parser regression
- Run format detection against known fixtures.
- Run each adapter's parse path.
- Verify parsed vs recognized-but-not-parsed classification.
- Confirm malformed and unknown files return clear errors.
- Verify parser warnings are retained.
- Confirm XZZ decryption and metadata behavior remain intact.

### B. Normalized model contract
- Validate top-level fields and arrays.
- Validate component-to-pin and net-to-pin references.
- Check finite coordinates and known units.
- Check bounds and outline against fixture data.
- Check optional side, radius, diode and voltage fields.
- Verify no values are fabricated when fields are absent.

### C. Browser import
- Load normalized JSON using the current app.
- For future raw-file import, verify byte detection and browser adapter output against Node output for the same fixture.
- Test wrong extensions and extensionless files to prove detection is byte-based.
- Test malformed, empty, very large and unsupported files.

### D. Viewer behavior
- Component and net search.
- Component, pin and net selection.
- Correct detail panel content.
- Pan, zoom, fit-to-board and reset.
- Outline and geometry visibility.
- Layer toggles and net highlighting when implemented.
- Graceful rendering when optional fields or geometry are absent.

### E. Device and performance
- Desktop Chromium-based browser.
- Desktop Firefox and Safari where available.
- iPad Safari: file picker, touch selection, pan, pinch zoom, scrolling and panel layout.
- Small and large board fixtures.
- Measure load time, parse time, render time and interaction responsiveness.

## 4. Fixture matrix

Maintain a fixture manifest with:
- Fixture ID and format.
- Source provenance and permission to use.
- File size.
- Expected detection result.
- Expected parse status.
- Expected component/pin/net counts.
- Expected outline/geometry availability.
- Known warnings and unsupported fields.

Use at least one representative fixture per format before claiming format-level browser support. Include multiple boards for formats with materially different variants.

## 5. Acceptance checks for current milestone

- [ ] Run JavaScript syntax checks on `boardviewer/web/app.js`.
- [ ] Run parser self-tests.
- [ ] Generate normalized JSON from a real board fixture.
- [ ] Load that JSON in the web app.
- [ ] Compare displayed component/net/pin counts with parser output.
- [ ] Verify coordinate orientation and bounds.
- [ ] Verify missing optional fields do not break the view.
- [ ] Record exact browser/device tested.

## 6. Acceptance checks for raw browser import

A format passes only when:
- [ ] Raw file selected in browser.
- [ ] Format detected from bytes.
- [ ] Existing adapter logic executes in browser.
- [ ] Normalized output matches the Node parser for the same fixture (allowing only documented deterministic differences).
- [ ] Component/pin/net data validated.
- [ ] Viewer search and selection work.
- [ ] Regression fixture added.
- [ ] Error and unsupported cases tested.

## 7. Change-specific testing

Every parser, schema or renderer change must include a focused test. For renderer changes, test at least one small and one large board. For format adapter changes, include a fixture for that format. For schema changes, test compatibility with previously generated normalized JSON.

## 8. Reporting template

Record:
- Commit SHA:
- Change summary:
- Commands executed:
- Test results:
- Fixtures used:
- Browsers/devices:
- Known failures:
- Remaining unverified behavior:

A test is **not run** unless its command was actually executed. A behavior is **not verified** unless observed against a fixture or device.
