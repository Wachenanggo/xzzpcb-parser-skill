/* formats/registry.js
 * Maps a detected format id to the adapter that parses it. Adding a format is a
 * one-line entry here plus its adapter file — the TRACE-style adapter model.
 */
"use strict";

const xzz = require("./xzz.js");
const bvr = require("./bvr.js");
const brd = require("./brd.js");
const bv2 = require("./bv2.js");
const bdv = require("./bdv.js");
const kicad = require("./kicad.js");
const gencad = require("./gencad.js");
const ipc356 = require("./ipc356.js");
const ipc2581 = require("./ipc2581.js");
const eagle = require("./eagle.js");
const fz = require("./fz.js");
const cst = require("./cst.js");
const altium = require("./altium.js");

// id (from detect.js) -> adapter { id, name, parse(bytes) -> Board }
const ADAPTERS = { xzz, bvr, brd, bv2, bdv, kicad, eagle, fz, cst, altium, gencad, ipc356, ipc2581 };

function adapterFor(id) {
  return ADAPTERS[id] || null;
}

module.exports = { ADAPTERS, adapterFor };
