"use strict";
const { Buffer } = require("buffer");
globalThis.Buffer = Buffer;
const xzz = require("./formats/xzz.js");
const brd = require("./formats/brd.js");
const gencad = require("./formats/gencad.js");

function parseBoard(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 4) throw new Error("File is too small to be a board file.");
  const ascii = (offset, value) => {
    if (offset + value.length > bytes.length) return false;
    for (let i=0;i<value.length;i++) if (bytes[offset+i] !== value.charCodeAt(i)) return false;
    return true;
  };
  if (ascii(0,"XZZPCB") || (bytes.length>0x10 && Array.from("XZZPCB").every((c,i)=>(bytes[i]^bytes[0x10])===c.charCodeAt(0)))) {
    return xzz.parse(bytes);
  }
  if ((bytes[0]===0x23 && bytes[1]===0xe2 && bytes[2]===0x63 && bytes[3]===0x28) ||
      ascii(0,"str_length:") || ascii(0,"BRDOUT:")) {
    const result=brd.parse(bytes);
    if (result) return result;
  }
  if (ascii(0,"$HEADER") || ascii(0,"$HEADER\r\n") || ascii(1,"$HEADER")) {
    const result=gencad.parse(bytes);
    if (result) return result;
  }
  // GenCAD exporters may prefix a BOM or whitespace.
  const head=new TextDecoder().decode(bytes.subarray(0,256)).replace(/^\uFEFF?\s*/,"");
  if (head.startsWith("$HEADER") && /GENCAD\s+1\.4/i.test(head)) {
    const result=gencad.parse(bytes);
    if (result) return result;
  }
  throw new Error("Unsupported board format. Detected neither XZZ PCB, encoded/plain Landrex BRD, nor GenCAD 1.4.");
}
module.exports = { parseBoard };
