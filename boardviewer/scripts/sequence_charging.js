#!/usr/bin/env node
/* sequence_charging.js — charging "working sequence" for a parsed board.
 *
 *   node sequence_charging.js <board file | board.json> [--adapter 19] [--json]
 *
 * Finds the charger IC by its part value, then walks the board's nets from
 * the charger's pins (following 0-ohm / "Short" jumpers) to build:
 *   1. the charging sequence, one step per stage, each with its expected
 *      voltage, and
 *   2. a separate "what to measure" checklist (probe point, expected value,
 *      what to suspect if it is wrong).
 * The two are kept apart on purpose: the sequence explains the order things
 * happen; the checklist is what to put the meter on.
 *
 * Expected voltages come from three sources, and each value says which:
 *   [calc]  worked out from resistor dividers read from the board,
 *   [chip]  a fixed value of the charger chip (its datasheet),
 *   [name]  read from the rail's net name (+3VPCU -> 3.3 V), or the adapter
 *           voltage you pass with --adapter.
 *
 * Charger profiles: BQ24780S (pin map checked against a real board's net
 * names). Other chargers need their own profile entry below.
 */
"use strict";

const fs = require("fs");
const path = require("path");

// ---------------------------------------------------------------- profiles
const PROFILES = [
  {
    id: "bq24780s",
    name: "TI BQ24780S",
    match: /BQ24780S?/i,
    pins: { ACN: 1, ACP: 2, CMSRC: 3, ACDRV: 4, ACOK: 5, ACDET: 6, PROCHOT: 10, SDA: 11, SCL: 12, BATSRC: 17, BATDRV: 18, SRN: 19, SRP: 20, ILIM: 21, LODRV: 23, REGN: 24, BTST: 25, HIDRV: 26, PHASE: 27, VCC: 28 },
    regn: 6.0, // V, internal LDO
    acdetMin: 2.4, // V, ACDET adapter-valid threshold
    ilimGain: 20, // V_ILIM = 20 x I_charge x R_sense
    acdrvBoost: 6, // ACDRV drives about 6 V above CMSRC when the input FETs are on
  },
];

// ---------------------------------------------------------------- loading
function loadBoard(file) {
  if (/\.json$/i.test(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const { detect } = require("./formats/detect.js");
  const { adapterFor } = require("./formats/registry.js");
  const bytes = new Uint8Array(fs.readFileSync(file));
  const d = detect(bytes);
  const a = adapterFor(d.id);
  if (!a) throw new Error(`No reader for ${d.name || "this file"}.`);
  return a.parse(bytes);
}

// ---------------------------------------------------------------- board graph
function graph(b) {
  const pin = new Map(b.pins.map((p) => [p.id, p]));
  const comp = new Map(b.components.map((c) => [c.ref, c]));
  const net = new Map(b.nets.map((n) => [n.name, n.pinIds.map((i) => pin.get(i))]));
  const pinsOf = (ref) => (comp.get(ref) ? comp.get(ref).pinIds.map((i) => pin.get(i)) : []);
  const onNet = (n) => net.get(n) || [];
  const isGnd = (n) => /^(A|D|P)?GND\b|^VSS$|^GND_/i.test(n || "");
  const value = (ref) => (comp.get(ref) && comp.get(ref).value) || "";
  const isR = (ref) => /^P?R\d/i.test(ref);
  const ohms = (ref) => {
    const v = value(ref).replace(/^\*/, "");
    if (/short|jump/i.test(v)) return 0;
    const m = /^(\d+(?:\.\d+)?)\s*([KkMmRr]?)(\d*)/.exec(v);
    if (!m) return NaN;
    let x = Number(m[1]);
    const u = m[2].toUpperCase();
    if (m[3] && u) x = Number(`${m[1]}.${m[3]}`); // 4K7 style
    return u === "K" ? x * 1e3 : u === "M" ? x * 1e6 : x;
  };
  const twoPin = (ref) => pinsOf(ref).length === 2;
  const other = (ref, n) => { const ps = pinsOf(ref); const o = ps.find((p) => p.net !== n); return o ? o.net : null; };
  const isShort = (ref) => (isR(ref) || /^P?J\d/i.test(ref)) && twoPin(ref) && ohms(ref) === 0;
  /** Nets joined to n through 0-ohm jumpers. */
  const same = (n) => {
    const seen = new Set([n]), q = [n];
    while (q.length) {
      const cur = q.pop();
      if (isGnd(cur)) continue;
      for (const p of onNet(cur)) if (isShort(p.componentRef)) { const o = other(p.componentRef, cur); if (o && !seen.has(o)) { seen.add(o); q.push(o); } }
    }
    return [...seen];
  };
  const pinsOnAll = (n) => same(n).flatMap(onNet);
  const pinNet = (ref, number) => { const p = pinsOf(ref).find((x) => String(x.number) === String(number)); return p ? p.net : null; };
  return { b, comp, pinsOf, onNet, isGnd, value, isR, ohms, twoPin, other, isShort, same, pinsOnAll, pinNet };
}

/** Rail voltage from a net name: +3VPCU -> 3.3, +5V_S5 -> 5, +1V8 -> 1.8, +1.05V -> 1.05. */
function nameVolts(n) {
  const m = /^\+?(\d+)(?:\.(\d+))?V(\d*)/i.exec(n || "") || /^\+?V(\d+)P(\d+)/i.exec(n || "");
  if (!m) return null;
  if (m[2] !== undefined && /^\+?\d+\.\d+V/i.test(n)) return Number(`${m[1]}.${m[2]}`);
  if (m[3]) return Number(`${m[1]}.${m[3]}`);
  const v = Number(m[1] + (m[2] ? "." + m[2] : ""));
  return v === 3 ? 3.3 : v;
}

const fmt = (v, d = 2) => (v == null || !Number.isFinite(v) ? "?" : `${Number(v.toFixed(d))} V`);
const refs = (list) => [...new Set(list)].join(", ");

// ---------------------------------------------------------------- sequence
function build(b, opts = {}) {
  const g = graph(b);
  const charger = b.components.find((c) => PROFILES.some((p) => p.match.test(c.value || "") || p.match.test(c.partNumber || "")));
  if (!charger) {
    const known = PROFILES.map((p) => p.name).join(", ");
    throw new Error(`No supported charger IC found by part value (known: ${known}). Part values are needed; this board has ${b.components.filter((c) => c.value).length} parts with values.`);
  }
  const P = PROFILES.find((p) => p.match.test(charger.value || "") || p.match.test(charger.partNumber || ""));
  const U = charger.ref;
  const net = (name) => g.pinNet(U, P.pins[name]);
  const adapterV = opts.adapter || 19;
  const known = new Map(); // net -> { v, src }

  const setV = (n, v, src) => { for (const x of g.same(n)) if (!known.has(x)) known.set(x, { v, src }); };
  const voltsOf = (n) => {
    if (g.isGnd(n)) return { v: 0, src: "gnd" };
    for (const x of g.same(n)) { if (known.has(x)) return known.get(x); const nv = nameVolts(x); if (nv != null) return { v: nv, src: "name" }; }
    return null;
  };
  /** Thevenin voltage of a net driven only through resistors to nets of known voltage. */
  const divider = (n) => {
    let num = 0, den = 0;
    const parts = [];
    for (const p of g.pinsOnAll(n)) {
      const r = p.componentRef;
      if (!g.isR(r) || !g.twoPin(r) || g.isShort(r)) continue;
      const R = g.ohms(r), o = g.other(r, p.net);
      const ov = o && voltsOf(o);
      if (!(R > 0) || !ov) continue;
      num += ov.v / R; den += 1 / R; parts.push(`${r} ${g.value(r).replace(/^\*/, "").split("_")[0]} to ${o}`);
    }
    return den ? { v: num / den, parts } : null;
  };
  const probe = (n) => {
    const ps = g.pinsOnAll(n);
    const pick = ps.find((p) => /^P?C\d/i.test(p.componentRef)) || ps.find((p) => /^TP|^PT/i.test(p.componentRef)) || ps[0];
    return pick ? `${pick.componentRef}.${pick.number}` : "?";
  };
  const icOn = (n, not) => g.pinsOnAll(n).filter((p) => /^P?U\d/i.test(p.componentRef) && p.componentRef !== not);
  const connOn = (n) => g.pinsOnAll(n).filter((p) => /^P?(J|CN)\d/i.test(p.componentRef) && !g.isShort(p.componentRef));
  const seriesR = (n) => g.pinsOnAll(n).filter((p) => g.isR(p.componentRef) && g.twoPin(p.componentRef) && !g.isShort(p.componentRef)).map((p) => ({ ref: p.componentRef, to: g.other(p.componentRef, p.net) }));
  const fetsWithPinOn = (n) => g.pinsOnAll(n).filter((p) => /^P?Q\d/i.test(p.componentRef));

  const steps = [], checks = [];
  const step = (title, detail, expect) => steps.push({ n: steps.length + 1, title, detail, expect });
  const check = (point, at, expect, suspect) => checks.push({ point, at, expect, suspect });

  // 1. adapter
  const acdet = net("ACDET");
  const acdetRs = seriesR(acdet);
  const hi = acdetRs.find((r) => r.to && !g.isGnd(r.to));
  const adapterNet = hi ? hi.to : null;
  if (!adapterNet) throw new Error("Could not find the adapter net from the ACDET divider.");
  setV(adapterNet, adapterV, "adapter");
  const jack = connOn(adapterNet);
  const jackRef = jack[0] && jack[0].componentRef;
  const tvs = g.pinsOnAll(adapterNet).filter((p) => /^P?D\d/i.test(p.componentRef) && g.pinsOf(p.componentRef).some((q) => g.isGnd(q.net)));
  const idNets = jackRef ? g.pinsOf(jackRef).filter((p) => !g.isGnd(p.net) && !g.same(adapterNet).includes(p.net)).map((p) => `pin ${p.number} ${p.net}`) : [];
  step("Adapter in", `${jackRef || "Adapter jack"} ${jack.map((p) => "pin " + p.number).join("/")} → ${adapterNet}.${tvs.length ? ` TVS ${refs(tvs.map((p) => p.componentRef))} to ground.` : ""}${idNets.length ? ` Other jack pins: ${idNets.join(", ")}.` : ""}`, `${adapterNet} = ${fmt(adapterV, 1)} [name: adapter rating]`);
  check(`${adapterNet} (adapter in)`, probe(adapterNet), fmt(adapterV, 1), `${jackRef || "jack"}, adapter, TVS ${refs(tvs.map((p) => p.componentRef)) || "-"} shorted`);

  // 2. ACDET
  const ad = divider(acdet);
  const ratio = ad ? ad.v / adapterV : null;
  const pullDowns = fetsWithPinOn(acdet).map((p) => p.componentRef);
  const pdGate = pullDowns.map((q) => g.pinsOf(q).find((p) => !g.isGnd(p.net) && !g.same(acdet).includes(p.net))).filter(Boolean);
  step("Adapter detect (ACDET)", `${U} pin ${P.pins.ACDET}. Divider: ${ad ? ad.parts.join(", ") : "?"}.${pullDowns.length ? ` ${refs(pullDowns)} can pull ACDET to ground (gate ${refs(pdGate.map((p) => p.net))}).` : ""}`, `${acdet} = ${fmt(ad && ad.v)} [calc]; adapter accepted above ${fmt(ratio ? P.acdetMin / ratio : null, 1)} [calc, ${P.acdetMin} V chip threshold]`);
  check(`${acdet} (${U} pin ${P.pins.ACDET})`, probe(acdet), `${fmt(ad && ad.v)} (must be over ${P.acdetMin} V)`, `divider ${refs((ad ? ad.parts : []).map((s) => s.split(" ")[0]))}${pullDowns.length ? `, ${refs(pullDowns)} on (check ${refs(pdGate.map((p) => p.net))})` : ""}`);

  // 3. charger supply
  const vccNet = net("VCC"), regn = net("REGN");
  setV(regn, P.regn, "chip");
  const vccPath = [];
  for (const r of seriesR(vccNet)) { vccPath.push(r.ref); for (const d of g.pinsOnAll(r.to).filter((p) => /^P?D\d/i.test(p.componentRef))) vccPath.push(d.componentRef); }
  const vccExpect = adapterV - 0.3;
  step("Charger power (VCC, REGN)", `${U} pin ${P.pins.VCC} VCC via ${refs(vccPath) || "?"}; pin ${P.pins.REGN} ${regn} is the chip's own LDO.`, `VCC ≈ ${fmt(vccExpect, 1)} [calc: adapter − diode]; ${regn} = ${fmt(P.regn, 1)} [chip]`);
  check(`${vccNet} (${U} pin ${P.pins.VCC})`, probe(vccNet), `≈ ${fmt(vccExpect, 1)}`, `${refs(vccPath)}`);
  check(`${regn} (${U} pin ${P.pins.REGN})`, probe(regn), fmt(P.regn, 1), `${U} (no VCC, or REGN cap shorted)`);

  // 4. ACOK -> EC
  const acok = net("ACOK");
  const acokNets = g.same(acok);
  const acokNet = acokNets.find((n) => !/^N\d/.test(n)) || acok;
  const ec = icOn(acok, U);
  const acokDiv = divider(acok);
  const ecRef = ec[0] && ec[0].componentRef;
  step("Adapter OK to EC (ACOK)", `${U} pin ${P.pins.ACOK} → ${acokNet}${ec.length ? ` → ${ec.map((p) => `${p.componentRef} pin ${p.number}`).join(", ")}` : ""}. Pull-up: ${acokDiv ? acokDiv.parts.join(", ") : "?"}.`, `${acokNet} = ${fmt(acokDiv && acokDiv.v)} with adapter [calc], 0 V without`);
  check(`${acokNet} (${U} pin ${P.pins.ACOK})`, probe(acok), fmt(acokDiv && acokDiv.v), `${U} (ACDET or VCC fault), pull-up ${refs((acokDiv ? acokDiv.parts : []).map((s) => s.split(" ")[0]))}`);

  // 5. input FETs -> system rail
  const acdrv = net("ACDRV"), acn = net("ACN"), acp = net("ACP");
  const gateR = seriesR(acdrv)[0];
  const gate = gateR ? gateR.to : acdrv;
  const inFets = [...new Set(fetsWithPinOn(gate).map((p) => p.componentRef))];
  const sysNet = g.same(acn).find((n) => !/^N\d/.test(n) && n !== acn) || acn;
  setV(sysNet, adapterV, "adapter");
  const acpSide = g.same(acp), acnSide = g.same(acn);
  const inSense = g.b.components.filter((c) => g.isR(c.ref) && g.twoPin(c.ref) && g.ohms(c.ref) > 0 && g.ohms(c.ref) < 0.1 && g.pinsOf(c.ref).some((p) => acpSide.includes(p.net)) && g.pinsOf(c.ref).some((p) => acnSide.includes(p.net))).map((c) => `${c.ref} ${g.ohms(c.ref) * 1000} mΩ`);
  step("Input switches on → system rail", `${U} pin ${P.pins.ACDRV} ACDRV${gateR ? ` → ${gateR.ref}` : ""} → gate of ${refs(inFets) || "?"} → input sense ${inSense.join(", ") || "?"} → ${sysNet}.`, `${sysNet} = ${fmt(adapterV, 1)} [adapter]; FET gate ≈ ${fmt(adapterV + P.acdrvBoost, 1)} when on [chip: CMSRC + ${P.acdrvBoost} V]`);
  check(`${gate} (input FET gate)`, probe(gate), `≈ ${fmt(adapterV + P.acdrvBoost, 1)} on, ≈ ${fmt(adapterV, 1)} off`, `${U} not driving ACDRV (no ACOK), ${gateR ? gateR.ref : ""}`);
  check(`${sysNet} (system rail)`, probe(sysNet), fmt(adapterV, 1), `${refs(inFets)} open, ${inSense.map((s) => s.split(" ")[0]).join(", ")} open, or ${sysNet} shorted`);

  // 6. always-on rails and EC supply
  const ecPower = ecRef ? [...new Set(g.pinsOf(ecRef).map((p) => p.net).filter((n) => n && !g.isGnd(n) && nameVolts(n) != null && /^\+/.test(n) && !/_(ON|EN|PG|PWRGD)$/i.test(n)))] : [];
  const alw = b.nets.map((n) => n.name).filter((n) => /PCU|ALW/i.test(n) && nameVolts(n) != null && /^\+/.test(n) && !/_EC|PLL|_LX|_OUT|_EN|LDO/i.test(n)).slice(0, 8);
  step("Always-on rails and EC power", `${sysNet} feeds the always-on regulators (rails found by name): ${alw.map((n) => `${n} ${fmt(nameVolts(n), 2)}`).join(", ") || "?"}.${ecRef ? ` EC ${ecRef} (${g.value(ecRef)}) power: ${ecPower.join(", ")}.` : ""}`, `${alw.map((n) => `${n} = ${fmt(nameVolts(n), 2)}`).join("; ")} [name]`);
  for (const n of alw) check(`${n} (always-on)`, probe(n), fmt(nameVolts(n), 2), `its regulator / enable; short on ${n}`);
  for (const n of ecPower) if (!alw.includes(n)) check(`${n} (EC ${ecRef} power)`, probe(n), fmt(nameVolts(n), 2), `EC supply filter / LDO`);

  // 7. SMBus
  const sda = net("SDA"), scl = net("SCL");
  const bus = [["SDA", sda], ["SCL", scl]].map(([k, n]) => {
    const all = g.same(n);
    const named = all.find((x) => !/^N\d/.test(x)) || n;
    const ecp = icOn(n, U).map((p) => `${p.componentRef} pin ${p.number}`);
    const bat = [];
    // Series resistors only (not pull-ups to a rail), then the connector right behind them.
    for (const r of seriesR(n)) if (r.to && !g.isGnd(r.to) && nameVolts(r.to) == null && g.ohms(r.ref) < 1000) for (const p of g.onNet(r.to).filter((x) => /^P?(J|CN)\d/i.test(x.componentRef))) bat.push(`${p.componentRef} pin ${p.number} via ${r.ref}`);
    const pu = divider(n);
    return { k, named, ecp, bat, pu };
  });
  const batConnRef = (bus.flatMap((x) => x.bat)[0] || "").split(" ")[0];
  step("EC talks to charger and battery (SMBus)", bus.map((x) => `${x.k} ${x.named}: ${U} pin ${P.pins[x.k]}${x.ecp.length ? ", " + x.ecp.join(", ") : ""}${x.bat.length ? ", " + x.bat.join(", ") : ""}`).join(". ") + ". The EC writes the charge voltage and current to the charger here.", bus.map((x) => `${x.named} idle ≈ ${fmt(x.pu && x.pu.v, 1)} [calc]`).join("; "));
  for (const x of bus) check(`${x.named} (SMBus ${x.k})`, probe(x.named), `≈ ${fmt(x.pu && x.pu.v, 1)} idle`, `pull-up missing, line shorted (ESD diode), EC ${ecRef || ""}`);

  // 8. charge stage
  const hid = net("HIDRV"), lod = net("LODRV"), ph = net("PHASE"), srp = net("SRP"), srn = net("SRN"), ilim = net("ILIM");
  const hiFet = [...new Set(fetsWithPinOn(hid).map((p) => p.componentRef))], loFet = [...new Set(fetsWithPinOn(lod).map((p) => p.componentRef))];
  const ind = g.pinsOnAll(ph).find((p) => /^P?L\d/i.test(p.componentRef));
  const lOut = ind ? g.other(ind.componentRef, ph) : null;
  const srpSide = g.same(srp), srnSide = g.same(srn);
  const chgSense = g.b.components.find((c) => g.isR(c.ref) && g.twoPin(c.ref) && g.ohms(c.ref) > 0 && g.ohms(c.ref) < 0.1 && g.pinsOf(c.ref).some((p) => srpSide.includes(p.net) || p.net === lOut) && g.pinsOf(c.ref).some((p) => srnSide.includes(p.net)));
  const direct = (n) => g.onNet(n).some((p) => /^P?(J|CN)\d/i.test(p.componentRef) && !g.isShort(p.componentRef));
  const batNet = srnSide.find((n) => direct(n) && !/^N\d/.test(n)) || srnSide.find(direct) || (chgSense ? g.pinsOf(chgSense.ref).map((p) => p.net).find((n) => srnSide.includes(n)) : null) || srn;
  const batConn = g.onNet(batNet).filter((p) => /^P?(J|CN)\d/i.test(p.componentRef) && !g.isShort(p.componentRef));
  const il = divider(ilim);
  const iMax = il && chgSense ? il.v / (P.ilimGain * g.ohms(chgSense.ref)) : null;
  step("Charging (buck stage)", `${U} HIDRV pin ${P.pins.HIDRV} → ${refs(hiFet)}, LODRV pin ${P.pins.LODRV} → ${refs(loFet)} → ${ind ? `${ind.componentRef} (${g.value(ind.componentRef)})` : "inductor"} → ${chgSense ? `${chgSense.ref} ${g.ohms(chgSense.ref) * 1000} mΩ` : "charge sense"} → ${batNet}${batConn.length ? ` → ${batConn.map((p) => `${p.componentRef} pin ${p.number}`).join("/")}` : ""}.`, `${batNet} = battery pack voltage, rising while charging; ILIM ${fmt(il && il.v)} → max ≈ ${iMax ? iMax.toFixed(1) + " A" : "?"} [calc: V_ILIM / (${P.ilimGain} × R_sense)]`);
  check(`${batNet} (battery)`, probe(batNet), "pack voltage (e.g. 3S 9–12.6 V, 4S 12–16.8 V)", `${chgSense ? chgSense.ref : "sense"} open, ${ind ? ind.componentRef : "inductor"} open, ${refs(hiFet.concat(loFet))} shorted, battery/connector`);
  check(`${ilim} (${U} pin ${P.pins.ILIM})`, probe(ilim), fmt(il && il.v), `ILIM divider ${refs((il ? il.parts : []).map((s) => s.split(" ")[0]))}; 0 V means charging is disabled`);
  check(`${ph} (switch node)`, probe(ph), "switching; DC meter shows ≈ battery voltage while charging, 0 V when idle", `${refs(hiFet.concat(loFet))}, no charge command from EC`);

  // 9. battery only
  const bdrv = net("BATDRV");
  const bR = seriesR(bdrv)[0];
  const bGate = g.same(bdrv).concat(bR ? g.same(bR.to) : []);
  const batFets = [...new Set(bGate.flatMap((n) => fetsWithPinOn(n).map((p) => p.componentRef)))];
  step("Running on battery (no adapter)", `${U} pin ${P.pins.BATDRV} BATDRV → BATFET ${refs(batFets) || "?"} connects the battery to ${sysNet}.`, `${sysNet} ≈ battery pack voltage [calc]`);
  check(`${sysNet} on battery only`, probe(sysNet), "≈ battery pack voltage", `BATFET ${refs(batFets)}, ${batConnRef || "battery connector"}`);

  return { board: b.name || "", charger: { ref: U, value: charger.value, profile: P.name }, adapterVolts: adapterV, steps, checks };
}

function toMarkdown(r) {
  const out = [];
  out.push(`# Charging sequence — ${r.charger.ref} ${r.charger.value} (${r.charger.profile} profile)`, "");
  out.push(`Adapter assumed ${r.adapterVolts} V (change with --adapter).`, "");
  out.push("## Sequence", "");
  for (const s of r.steps) out.push(`${s.n}. **${s.title}** — ${s.detail}`, `   - Expected: ${s.expect}`, "");
  out.push("## What to measure", "");
  out.push("| # | Point | Probe at | Expected | If wrong, suspect |", "|---|---|---|---|---|");
  r.checks.forEach((c, i) => out.push(`| ${i + 1} | ${c.point} | ${c.at} | ${c.expect} | ${c.suspect} |`));
  out.push("", "[calc] worked out from parts on the board · [chip] charger datasheet value · [name] from the net name or the adapter rating. Not checked against a working board.");
  return out.join("\n");
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--") && !/^\d/.test(a));
  if (!file) { console.error("usage: node sequence_charging.js <board file | board.json> [--adapter 19] [--json]"); process.exit(1); }
  const ai = args.indexOf("--adapter");
  const adapter = ai >= 0 ? Number(args[ai + 1]) : undefined;
  try {
    const r = build(loadBoard(path.resolve(file)), { adapter });
    process.stdout.write(args.includes("--json") ? JSON.stringify(r, null, 2) + "\n" : toMarkdown(r) + "\n");
  } catch (e) {
    console.error(e.message);
    process.exit(3);
  }
}

module.exports = { build, toMarkdown, nameVolts, PROFILES };
