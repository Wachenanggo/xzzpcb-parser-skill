"use strict";
const xzz = require("./formats/xzz.js");

function parseXzz(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 0x44) throw new Error("File is too small to be an XZZ PCB boardview.");
  const magic = String.fromCharCode(...bytes.subarray(0, 6));
  let matches = magic === "XZZPCB";
  if (!matches && bytes.length > 0x10) {
    const key = bytes[0x10];
    matches = Array.from("XZZPCB").every((c, i) => (bytes[i] ^ key) === c.charCodeAt(0));
  }
  if (!matches) throw new Error("This file does not have the XZZ PCB signature. The selected file may use another boardview format.");
  return xzz.parse(bytes);
}
module.exports = { parseXzz };
