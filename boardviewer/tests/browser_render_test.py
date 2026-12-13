#!/usr/bin/env python3
"""iRepairLab BV — headless browser regression test for XZZ rendering.

Builds the static site exactly like .github/workflows/irepairlab-bv-pages.yml,
serves it locally, opens the MAIN app (index.html), imports each .pcb fixture
through the "Open board files" input, and asserts that the integrated
full-layer canvas actually contains drawn board pixels and is framed.

Usage:
  python3 boardviewer/tests/browser_render_test.py [extra.pcb ...] [--shots DIR]

Requires: node/npx (esbuild), Python Playwright + Chromium/Chrome.
CryptoJS is served from the local npm package instead of cdnjs so the test
runs offline; the production page still loads it from cdnjs.
"""
import functools
import http.server
import os
import shutil
import subprocess
import sys
import tempfile
import threading

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)  # boardviewer/
SCRIPTS = os.path.join(ROOT, "scripts")
WEB = os.path.join(ROOT, "web")
CDN_CRYPTO = "https://cdnjs.cloudflare.com/ajax/libs/crypto-js/4.1.1/crypto-js.min.js"
BG = (0x00, 0x10, 0x23)


def build_site(dest):
    shutil.copytree(WEB, dest, dirs_exist_ok=True)
    subprocess.run(
        ["npx", "--yes", "esbuild", "browser_entry.js", "--bundle", "--platform=browser",
         "--format=iife", "--global-name=IRXzzParser", "--outfile=" + os.path.join(dest, "board-parser.js"),
         "--log-level=warning"],
        cwd=SCRIPTS, check=True)
    for f in ["render_layers.js", "render_layers.css", "raw_parser.js", "part_data_parser.js", "obdata_parser.js"]:
        shutil.copy(os.path.join(SCRIPTS, f), dest)


def serve(directory):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=directory)
    http.server.SimpleHTTPRequestHandler.log_message = lambda *a, **k: None
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


# Count non-background pixels in the layer iframe canvas and report its size,
# scene bounds, and whether drawn content lies within the visible canvas.
CANVAS_PROBE = """() => {
  const c = document.getElementById('pcb');
  if (!c) return {error: 'no #pcb canvas'};
  const g = c.getContext('2d');
  const w = c.width, h = c.height;
  if (!w || !h) return {w, h, drawn: 0};
  const d = g.getImageData(0, 0, w, h).data;
  let drawn = 0, minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 4;
    if (Math.abs(d[i] - %d) + Math.abs(d[i+1] - %d) + Math.abs(d[i+2] - %d) > 30) {
      drawn++; if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
    }
  }
  const s = window.pcbDebug && window.pcbDebug.scene;
  return {w, h, cssW: c.clientWidth, cssH: c.clientHeight, drawn, bbox: [minX, minY, maxX, maxY],
          pins: s ? s.pins.length : 0, parts: s ? s.partsList.length : 0,
          nets: s ? s.netsList.length : 0, segments: s ? s.segments.length : 0};
}""" % BG


def run(fixtures, shots=None):
    tmp = tempfile.mkdtemp(prefix="irbv-site-")
    build_site(tmp)
    httpd = serve(tmp)
    url = "http://127.0.0.1:%d/index.html" % httpd.server_address[1]
    crypto = os.path.join(SCRIPTS, "node_modules", "crypto-js", "crypto-js.js")
    failures = []
    with sync_playwright() as p:
        exe = shutil.which("google-chrome") or shutil.which("chromium")
        browser = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        for viewport, label in [({"width": 1280, "height": 800}, "desktop"),
                                ({"width": 1180, "height": 820}, "ipad-landscape"),
                                ({"width": 744, "height": 1133}, "ipad-mini-portrait")]:
            for fx in fixtures:
                name = "%s @ %s" % (os.path.basename(fx), label)
                ctx = browser.new_context(viewport=viewport, has_touch=label != "desktop",
                                          device_scale_factor=2 if label != "desktop" else 1)
                page = ctx.new_page()
                errors = []
                page.on("pageerror", lambda e, errors=errors: errors.append(str(e)))
                page.route(CDN_CRYPTO, lambda r: r.fulfill(path=crypto, content_type="application/javascript"))
                page.goto(url)
                page.wait_for_load_state("load")
                page.set_input_files("#board-file", fx)
                frame = page.frame_locator("#layer-view")
                try:
                    page.wait_for_function(
                        "() => { const w = document.getElementById('layer-view').contentWindow;"
                        " return w && w.pcbDebug && w.pcbDebug.scene; }", timeout=15000)
                except Exception:
                    pass
                page.wait_for_timeout(400)
                inner = page.frame(url=lambda u: u.endswith("full-layer-viewer.html"))
                probe = inner.evaluate(CANVAS_PROBE) if inner else {"error": "no layer frame"}
                # View round-trip: explorer and back must not throw and must keep the board drawn.
                if probe.get("drawn", 0) >= 50 and page.is_visible("#show-board"):
                    page.click("#show-board")
                    page.wait_for_timeout(200)
                    if not page.is_visible("#board") or page.inner_text("#counts").startswith("0 parts"):
                        errors.append("explorer view empty after switching back")
                    page.click("#show-layers")
                    page.wait_for_timeout(400)
                    probe2 = inner.evaluate(CANVAS_PROBE)
                    if probe2.get("drawn", 0) < 50:
                        errors.append("layer canvas blank after view round-trip")
                status = page.inner_text("#board-status")
                iframe_visible = page.is_visible("#layer-view")
                if shots:
                    os.makedirs(shots, exist_ok=True)
                    page.screenshot(path=os.path.join(shots, "%s_%s.png" % (os.path.splitext(os.path.basename(fx))[0], label)))
                problems = []
                if errors:
                    problems.append("page errors: %s" % errors)
                if not iframe_visible:
                    problems.append("full-layer view not shown")
                if probe.get("error"):
                    problems.append(probe["error"])
                else:
                    if not probe.get("cssW") or not probe.get("cssH"):
                        problems.append("canvas has zero CSS size")
                    if probe.get("drawn", 0) < 50:
                        problems.append("canvas is blank (%s drawn samples)" % probe.get("drawn"))
                    else:
                        x0, y0, x1, y1 = probe["bbox"]
                        span = max((x1 - x0) / probe["w"], (y1 - y0) / probe["h"])
                        if span < 0.5:
                            problems.append("board not framed: drawn bbox spans only %.0f%% of canvas" % (span * 100))
                print(("FAIL" if problems else "ok  ") + " - " + name + " | status=%r | %s" % (status, probe))
                for pr in problems:
                    print("       " + pr)
                if problems:
                    failures.append(name)
                ctx.close()
        browser.close()
    httpd.shutdown()
    shutil.rmtree(tmp, ignore_errors=True)
    return failures


if __name__ == "__main__":
    args = sys.argv[1:]
    shots = None
    if "--shots" in args:
        i = args.index("--shots")
        shots = args[i + 1]
        del args[i:i + 2]
    fx_dir = os.path.join(HERE, "fixtures")
    fixtures = sorted(os.path.join(fx_dir, f) for f in os.listdir(fx_dir) if f.lower().endswith(".pcb"))
    fixtures += [os.path.abspath(a) for a in args]
    failed = run(fixtures, shots)
    print("\n%d failure(s)" % len(failed) if failed else "\nall browser render checks passed")
    sys.exit(1 if failed else 0)
