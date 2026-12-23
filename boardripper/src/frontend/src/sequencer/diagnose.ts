/**
 * Measurement-aware investigation of one net.
 *
 * Works only from the board file and the recorded readings. It says what is
 * known, lists explanations as hypotheses, and picks the next measurement that
 * separates them. It never names a faulty part, never supplies an expected
 * value without a source, and never suggests injecting power.
 */
import type { BoardData } from '../parsers/types';
import { pinDisplayId } from '../parsers/types';
import { componentKind, copperView, isGroundNet, netView, pinView, signalClass, type ComponentKind } from './board-model';
import { seriesBridges, type Bridge } from './graph';
import type { Claim } from './evidence';
import {
  formatValue, KIND_LABEL, pointLabel, POWER_LABEL, UNPOWERED_KINDS,
  type Measurement, type MeasurementKind, type PowerState, type ReferenceValue,
} from './measurements';

/** Readings within this fraction of a cited reference are called "close to" it. */
export const REFERENCE_BAND = 0.15;
/** At or below this, a meter cannot tell the net from its own leads. */
export const LEAD_RESISTANCE_OHMS = 1;
/** Below this a powered DC reading is reported as "no voltage". */
export const NO_VOLTAGE_V = 0.05;

export interface ProbePoint { refdes: string; pin: string; net: string; partIndex: number; pinIndex: number; why: string }

export interface NextTest {
  purpose: string;
  probe: ProbePoint;
  ground: ProbePoint | null;
  kind: MeasurementKind;
  powerState: PowerState;
  meterMode: string;
  reference: ReferenceValue | null;
  interpretation: string[];
  safety: string[];
  basis: string;
}

export interface Investigation {
  net: string;
  facts: Claim[];
  findings: Claim[];
  hypotheses: Claim[];
  unknowns: Claim[];
  next: NextTest | null;
  /** Parts from this net to ground, listed as branches to check, not suspects ranked by likelihood. */
  shuntBranches: { refdes: string; kind: ComponentKind; partIndex: number }[];
}

const PROBE_RANK: Partial<Record<ComponentKind, number>> = {
  testpoint: 0, capacitor: 1, inductor: 2, ferrite: 2, resistor: 3, fuse: 3, diode: 4, connector: 6, ic: 8,
};

/** The easiest pad to reach on a net: a test point, then a two-terminal part. */
export function probePoint(board: BoardData, net: string, not: ReadonlySet<string> = new Set()): ProbePoint | null {
  let best: ProbePoint | null = null;
  let bestRank = Infinity;
  for (const { partIndex, pinIndex } of board.nets.get(net)?.pinIndices ?? []) {
    const part = board.parts[partIndex];
    if (not.has(part.name)) continue;
    const kind = componentKind(part.name);
    const rank = (PROBE_RANK[kind] ?? 7) + (part.pins.length > 8 ? 4 : 0);
    if (rank < bestRank) {
      bestRank = rank;
      best = {
        refdes: part.name, pin: pinDisplayId(part.pins[pinIndex], pinIndex), net, partIndex, pinIndex,
        why: kind === 'testpoint' ? 'test point' : part.pins.length <= 2 ? 'two-terminal part, easy to reach' : 'only larger parts are on this net; probe with care',
      };
    }
  }
  return best;
}

/** Closest ground pad to a probe point, so the reading has a stated reference. */
export function groundNear(board: BoardData, at: ProbePoint): ProbePoint | null {
  const from = board.parts[at.partIndex].pins[at.pinIndex];
  let best: ProbePoint | null = null;
  let bestScore = Infinity;
  for (const [name, net] of board.nets) {
    if (!isGroundNet(name)) continue;
    for (const { partIndex, pinIndex } of net.pinIndices) {
      const part = board.parts[partIndex];
      const pin = part.pins[pinIndex];
      if (part.pins.length > 8 || pin.side !== from.side) continue;
      const d = (pin.position.x - from.position.x) ** 2 + (pin.position.y - from.position.y) ** 2;
      if (d < bestScore) {
        bestScore = d;
        best = { refdes: part.name, pin: pinDisplayId(pin, pinIndex), net: name, partIndex, pinIndex, why: 'nearest ground pad on the same side' };
      }
    }
  }
  return best;
}

const UNPOWERED_SAFETY = [
  'Disconnect the battery and all external power.',
  'Let the rails discharge and confirm 0 V before switching the meter to this mode.',
];
const POWERED_SAFETY = [
  'Confirm ground continuity with power off before you power the board.',
  'Do not let the probe slip across neighbouring pins.',
];

function storedReference(board: BoardData, p: ProbePoint, kind: MeasurementKind): ReferenceValue | null {
  const want = kind === 'diode_mode' ? 'diode' : kind === 'voltage' ? 'voltage' : null;
  const r = want && pinView(board, p.partIndex, p.pinIndex)?.references.find(x => x.kind === want);
  return r ? { value: r.volts, open: r.open, raw: r.raw, source: r.source } : null;
}

function makeTest(board: BoardData, probe: ProbePoint, kind: MeasurementKind, purpose: string, interpretation: string[]): NextTest {
  const unpowered = UNPOWERED_KINDS.has(kind);
  return {
    purpose, probe, kind,
    ground: groundNear(board, probe),
    powerState: unpowered ? 'isolated_unpowered' : 'standby',
    meterMode: kind === 'diode_mode' ? 'Diode mode, red probe on ground, black probe on the point (same polarity as your reference)'
      : kind === 'resistance' ? 'Ohms, auto range' : 'DC volts',
    reference: storedReference(board, probe, kind),
    interpretation,
    safety: unpowered ? UNPOWERED_SAFETY : POWERED_SAFETY,
    basis: `Board file: ${probe.refdes}.${probe.pin} is on ${probe.net}`,
  };
}

export type Comparison = 'close' | 'low' | 'high' | 'open' | 'not_open';

export function compareToReference(m: Measurement, ref: ReferenceValue): Comparison | null {
  if (ref.open) return m.reading.open ? 'close' : 'not_open';
  if (m.reading.open) return 'open';
  if (ref.value == null || m.reading.value == null) return null;
  if (ref.value === 0) return Math.abs(m.reading.value) < NO_VOLTAGE_V ? 'close' : 'high';
  const d = (m.reading.value - ref.value) / Math.abs(ref.value);
  return Math.abs(d) <= REFERENCE_BAND ? 'close' : d < 0 ? 'low' : 'high';
}

/** Readings of the same point, mode and power state that disagree. */
export function conflicts(ms: readonly Measurement[]): [Measurement, Measurement][] {
  const out: [Measurement, Measurement][] = [];
  const last = new Map<string, Measurement>();
  for (const m of ms) {
    if (m.kind === 'waveform' || m.kind === 'visual') continue;
    const key = [m.refdes, m.pin, m.net, m.kind, m.powerState, m.meterMode].join('|');
    const p = last.get(key);
    if (p) {
      const a = p.reading, b = m.reading;
      const differ = a.open !== b.open
        || (a.value != null && b.value != null && Math.abs(a.value - b.value) > REFERENCE_BAND * Math.max(Math.abs(a.value), Math.abs(b.value), 1e-9)
          && Math.abs(a.value - b.value) > 0.01);
      if (differ) out.push([p, m]);
    }
    last.set(key, m);
  }
  return out;
}

type Low = 'low_path' | 'open_path' | 'no_voltage' | 'has_voltage' | 'normal' | 'inconclusive';

export function investigate(board: BoardData, net: string, all: readonly Measurement[]): Investigation | null {
  const view = netView(board, net);
  if (!view) return null;
  const ms = all.filter(m => m.net === net);
  const facts: Claim[] = [], findings: Claim[] = [], hypotheses: Claim[] = [], unknowns: Claim[] = [];
  const series = view.ground ? [] : seriesBridges(board, net);
  const shuntBranches = view.ground ? [] : view.components
    .filter(c => {
      const pins = board.parts[c.partIndex].pins;
      return pins.length === 2 && pins.some(p => isGroundNet(p.net));
    })
    .map(({ refdes, kind, partIndex }) => ({ refdes, kind, partIndex }));

  facts.push({ id: 'net', evidence: 'SOURCE_VERIFIED', basis: 'Board file net table', statement: `${net} joins ${view.pinCount} pins on ${view.components.length} components.` });
  if (view.description) facts.push({ id: 'desc', evidence: 'SOURCE_VERIFIED', basis: 'Net description stored in the board file', statement: view.description });
  if (series.length) facts.push({ id: 'series', evidence: 'SOURCE_VERIFIED', basis: 'Both pins of each part read from the board file', statement: `In-line two-terminal parts leaving this net: ${listBridges(series)}.` });
  const copper = copperView(board, net);
  if (copper.hasCopper) facts.push({ id: 'copper', evidence: 'SOURCE_VERIFIED', basis: 'Copper geometry stored under this net name', statement: `Copper: ${copper.traces} trace segments, ${copper.vias} vias${copper.surfaces ? `, ${copper.surfaces} pours` : ''}${copper.layers.length ? ` on ${copper.layers.length} layer(s)` : ''}.` });
  const cls = signalClass(net);
  if (cls !== 'UNKNOWN') findings.push({ id: 'class', evidence: 'INFERRED', basis: 'Net name only', statement: `The name suggests a ${cls.toLowerCase()} net. That is not proof of its function or voltage.` });

  // --- readings -------------------------------------------------------------
  const state = new Map<string, Low>();
  const measuredNets = new Map<string, Measurement[]>();
  for (const m of all) if (m.net) measuredNets.set(m.net, [...(measuredNets.get(m.net) ?? []), m]);

  const clash = conflicts(ms);
  clash.forEach(([a, b], i) => findings.push({
    id: `conflict${i}`, evidence: 'CONFLICTED', basis: 'Same point, mode and power state, recorded twice',
    statement: `${pointLabel(a)}: ${formatValue(a.reading.value, a.reading.open, a.kind)}, then ${formatValue(b.reading.value, b.reading.open, b.kind)}. Repeat the reading before relying on either.`,
  }));

  for (const m of ms) {
    const shown = m.kind === 'waveform' || m.kind === 'visual' ? m.reading.raw : formatValue(m.reading.value, m.reading.open, m.kind);
    facts.push({ id: `m:${m.id}`, evidence: 'SOURCE_VERIFIED', basis: `Recorded ${m.at.slice(0, 16).replace('T', ' ')} UTC${m.technician ? ` by ${m.technician}` : ''}; ${POWER_LABEL[m.powerState].toLowerCase()}`, statement: `${KIND_LABEL[m.kind]} at ${pointLabel(m)}: ${shown}.` });
    state.set(m.kind, judge(m, view.ground, findings));
  }

  const latestLow = state.get('resistance') === 'low_path' || state.get('diode_mode') === 'low_path' || state.get('continuity') === 'low_path';
  const latestOpen = state.get('diode_mode') === 'open_path' || state.get('resistance') === 'open_path';
  const volts = state.get('voltage');
  const unpoweredOk = !latestLow && !latestOpen && (state.get('diode_mode') === 'normal' || state.get('resistance') === 'normal');

  // --- hypotheses and the next test -----------------------------------------
  let next: NextTest | null = null;
  const untested = series.filter(b => !measuredNets.get(b.farNet)?.some(m => UNPOWERED_KINDS.has(m.kind)));
  const untestedV = series.filter(b => !measuredNets.get(b.farNet)?.some(m => m.kind === 'voltage'));
  const probe = probePoint(board, net);
  const far = (b: Bridge) => probePoint(board, b.farNet, new Set([b.refdes])) ?? probePoint(board, b.farNet);

  if (view.ground) {
    findings.push({ id: 'gnd', evidence: 'SOURCE_VERIFIED', basis: 'Net name in the board file', statement: 'This is a ground net. Use it as the reference; choose the rail or signal you are chasing to investigate.' });
  } else if (clash.length && probe) {
    const [, m] = clash[clash.length - 1];
    next = makeTest(board, probe, m.kind, 'Settle the two readings that disagree.', ['Same as one of the earlier readings: use that one.', 'Different again: check the probe contact, the power state and the meter lead before going on.']);
    next.powerState = m.powerState;
    if (m.kind === 'waveform' || m.kind === 'visual') next = null;
  } else if (latestLow) {
    hypotheses.push({ id: 'h-shunt', evidence: 'HYPOTHESIS', basis: `${shuntBranches.length} two-terminal parts connect this net to ground`, statement: 'A part between this net and ground is leaking or shorted.' });
    hypotheses.push({ id: 'h-load', evidence: 'HYPOTHESIS', basis: 'Every IC on the net is a parallel path', statement: 'An IC on this net is pulling it low, or this net normally reads low (large processor rails do).' });
    if (series.length) hypotheses.push({ id: 'h-far', evidence: 'HYPOTHESIS', basis: listBridges(series), statement: 'The low path is on a neighbouring net and is seen through an in-line part.' });
    const b = untested[0], p = b && far(b);
    if (b && p) next = makeTest(board, p, 'resistance', `Read the other side of ${b.refdes} to see which side the low path is on.`, [
      `Lower than on ${net}: the low path is on the ${b.farNet} side.`,
      `Higher than on ${net} by about the value of ${b.refdes}: the low path is on the ${net} side.`,
      `The same: ${b.refdes} is close to 0 Ω in circuit, so this test cannot tell the sides apart. Compare with a known-good board.`,
    ]);
    else if (probe && !ms.some(m => m.kind === 'diode_mode')) next = makeTest(board, probe, 'diode_mode', 'Confirm the low path in a second mode.', [
      'Close to zero: agrees with a low-resistance path.',
      'A normal junction drop: the low ohms reading may be normal loading, not a short.',
    ]);
    else unknowns.push({ id: 'u-branch', evidence: 'UNKNOWN', basis: 'All in-line neighbours are measured', statement: 'Which branch carries the low path. Resistance readings alone cannot tell parallel parts apart; compare with a known-good board or use thermal inspection within a documented supply limit.' });
  } else if (volts === 'no_voltage' && !unpoweredOk && !latestOpen && probe) {
    hypotheses.push({ id: 'h-supply', evidence: 'HYPOTHESIS', basis: 'No voltage measured in the recorded power state', statement: 'The net is not being supplied or enabled in this power state.' });
    hypotheses.push({ id: 'h-short', evidence: 'HYPOTHESIS', basis: 'No voltage measured in the recorded power state', statement: 'The net is held down by a low path to ground.' });
    next = makeTest(board, probe, 'resistance', 'Separate "not supplied" from "held low".', [
      'Near 0 Ω: supports a low path to ground. Leave power off and look at the branches.',
      'Clearly higher: the net is not held low. Look at its supply and enable next.',
    ]);
  } else if (volts === 'no_voltage') {
    hypotheses.push({ id: 'h-supply', evidence: 'HYPOTHESIS', basis: 'No voltage, and the unpowered reading did not show a low path', statement: 'The net is not being supplied or enabled in this power state.' });
    if (series.length) hypotheses.push({ id: 'h-open', evidence: 'HYPOTHESIS', basis: listBridges(series), statement: 'An in-line part or its joint is open.' });
    const b = untestedV[0], p = b && far(b);
    if (b && p) next = makeTest(board, p, 'voltage', `Check whether voltage reaches the other side of ${b.refdes}.`, [
      `Voltage present there: ${b.refdes} or its joints may be open. Confirm with power off.`,
      'No voltage there either: keep following the supply; the file does not say which side is the source.',
    ]);
    else unknowns.push({ id: 'u-src', evidence: 'UNKNOWN', basis: 'The board file has no signal direction', statement: 'Which part supplies this net. Use the schematic or the IC datasheet to find the source and its enable.' });
  } else if (latestOpen) {
    hypotheses.push({ id: 'h-openpath', evidence: 'HYPOTHESIS', basis: 'Reading is open where the reference is not', statement: 'The path from this point is broken: a lifted pad, open part or damaged trace.' });
    const m = ms.find(x => x.reading.open);
    const p = probePoint(board, net, new Set(m?.refdes ? [m.refdes] : []));
    if (p) next = makeTest(board, p, 'diode_mode', 'Read the same net at another part.', [
      'Normal there: the break is between the two points.',
      'Open there too: the break is nearer the IC, or the reference does not match this board.',
    ]);
  } else if (volts === 'has_voltage') {
    findings.push({ id: 'present', evidence: 'INFERRED', basis: 'Recorded voltage', statement: 'The net has voltage in this power state. Whether the value is correct needs a schematic, datasheet or known-good reading.' });
    const b = untestedV[0], p = b && far(b);
    if (b && p) next = makeTest(board, p, 'voltage', `Check the voltage on the other side of ${b.refdes}.`, [
      'About the same: the in-line part is passing it.', `Missing or much lower: look at ${b.refdes} and what loads ${b.farNet}.`,
    ]);
  } else if (unpoweredOk && probe) {
    next = makeTest(board, probe, 'voltage', 'The unpowered reading looks normal. Check the net with power applied.', [
      'Voltage present: compare with the schematic value for this power state.',
      'No voltage: look at the supply and enable of this net.',
    ]);
  } else if (probe) {
    const kind: MeasurementKind = storedReference(board, probe, 'diode_mode') || ms.some(m => m.kind === 'resistance') ? 'diode_mode' : 'resistance';
    next = makeTest(board, probe, kind, 'Start with power off: check the net for a low path to ground.', [
      'Near zero: treat as a possible low path; do not power the board to "see what happens".',
      storedReference(board, probe, kind) ? 'Close to the stored reading: nothing abnormal on this net with power off.' : 'Otherwise: compare with the same point on a known-good board. No reference is stored in this file.',
    ]);
  }

  if (!view.ground) unknowns.push({ id: 'u-dir', evidence: 'UNKNOWN', basis: 'Not stored in boardview files', statement: 'Signal direction, start-up order and the voltage this net should have.' });
  if (next && !next.reference) unknowns.push({ id: 'u-ref', evidence: 'UNKNOWN', basis: 'No reference in the board file for this test', statement: 'Expected value for the next test. Take it from the schematic, the datasheet or a known-good board and cite it.' });
  return { net, facts, findings, hypotheses, unknowns, next, shuntBranches };
}

function listBridges(b: Bridge[]): string {
  const shown = b.slice(0, 6).map(x => `${x.refdes} to ${x.farNet}`).join(', ');
  return b.length > 6 ? `${shown} and ${b.length - 6} more` : shown;
}

function judge(m: Measurement, ground: boolean, findings: Claim[]): Low {
  const at = pointLabel(m);
  const shown = formatValue(m.reading.value, m.reading.open, m.kind);
  if (m.reference) {
    const c = compareToReference(m, m.reference);
    const ref = m.reference.open ? 'OL' : formatValue(m.reference.value, false, m.kind);
    const say = (evidence: Claim['evidence'], text: string) => findings.push({
      id: `f:${m.id}`, evidence, basis: `Reference ${ref} from ${m.reference!.source}; within ${REFERENCE_BAND * 100}% counts as close`, statement: `${at}: ${shown} ${text}`,
    });
    if (c === 'close') { say('INFERRED', 'is close to the reference.'); return m.kind === 'voltage' ? 'has_voltage' : 'normal'; }
    if (c === 'low') {
      say('INFERRED', `is below the reference (${ref}).`);
      if (m.kind === 'voltage') return (m.reading.value ?? 0) < NO_VOLTAGE_V ? 'no_voltage' : 'has_voltage';
      return ground ? 'normal' : 'low_path';
    }
    if (c === 'open') { say('INFERRED', `where the reference is ${ref}.`); return 'open_path'; }
    if (c === 'high') { say('INFERRED', `is above the reference (${ref}). Check probe contact and polarity.`); return m.kind === 'voltage' ? 'has_voltage' : 'inconclusive'; }
    if (c === 'not_open') { say('INFERRED', 'where the reference is OL: something is conducting that the reference board does not have.'); return 'low_path'; }
  }
  const v = m.reading.value;
  if (m.kind === 'voltage' && v != null) return Math.abs(v) < NO_VOLTAGE_V ? 'no_voltage' : 'has_voltage';
  if ((m.kind === 'resistance' || m.kind === 'continuity') && v != null && !ground) {
    if (v <= LEAD_RESISTANCE_OHMS) {
      findings.push({ id: `f:${m.id}`, evidence: 'INFERRED', basis: `At or below ${LEAD_RESISTANCE_OHMS} Ω a meter cannot separate the net from its own leads`, statement: `${at}: ${shown} is a very low path. One in-circuit reading does not prove a short.` });
      return 'low_path';
    }
    findings.push({ id: `f:${m.id}`, evidence: 'UNKNOWN', basis: 'No reference given', statement: `${at}: ${shown} is not near zero. Whether it is normal needs a known-good reading.` });
    return 'normal';
  }
  if (m.kind === 'diode_mode' && v != null && !ground) {
    if (Math.abs(v) < 0.005) {
      findings.push({ id: `f:${m.id}`, evidence: 'INFERRED', basis: 'Diode mode shows almost no drop', statement: `${at}: ${shown} agrees with a very low path. Confirm in ohms.` });
      return 'low_path';
    }
    findings.push({ id: `f:${m.id}`, evidence: 'UNKNOWN', basis: 'No reference given', statement: `${at}: ${shown} needs a known-good reading to judge.` });
    return 'normal';
  }
  return 'inconclusive';
}
