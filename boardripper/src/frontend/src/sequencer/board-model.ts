/**
 * Adapter between the app's `BoardData` (what every parser here produces) and
 * the shape Circuit Sequencer works on: components with pins, complete net
 * membership ("hyperedges"), copper kept apart from connectivity, and a source
 * on everything.
 *
 * Views are built on demand from BoardData, so opening the workspace on a
 * 50,000-pin board costs nothing until something is selected. `buildLedger`
 * is the only whole-board conversion and runs only on export.
 *
 * Nothing is filled in: a field the file does not carry is null.
 */
import type { BoardData, Part, Pin } from '../parsers/types';
import { isGroundRail, pinDisplayId } from '../parsers/types';

export type SignalClass = 'GROUND' | 'CLOCK' | 'DATA' | 'CONTROL' | 'POWER' | 'UNKNOWN';

// Same patterns and order as circuit-sequencer/scripts/extract_boardview.py.
const GROUND = /(^GND$|GROUND|^VSS|PGND|AGND|DGND)/i;
const CLOCK = /(CLK|CLOCK|XTAL|OSC|32K|24M|19M)/i;
const DATA = /(I2C|SPMI|SPI|UART|PCIE|MIPI|USB|NAND|SDIO|TX|RX|SDA|SCL)/i;
const CONTROL = /(EN|ENABLE|RESET|RST|BUTTON|WAKE|IRQ|INT|HOLD|DET|PGOOD)/i;
const POWER = /(^PP|VDD|VCC|VBAT|BAT|VSYS|VPH|VBUS|ALWAYS|LDO|BUCK|BOOST)/i;

/** Net class read off the net's NAME — a label for grouping, not evidence. */
export function signalClass(net: string | null): SignalClass {
  if (!net) return 'UNKNOWN';
  if (GROUND.test(net)) return 'GROUND';
  if (CLOCK.test(net)) return 'CLOCK';
  if (DATA.test(net)) return 'DATA';
  if (CONTROL.test(net)) return 'CONTROL';
  if (POWER.test(net)) return 'POWER';
  return 'UNKNOWN';
}

export function isGroundNet(net: string | null): boolean {
  return !!net && (isGroundRail(net) || /^(VSS|GROUND)$/i.test(net));
}

/** Names files give to pins that connect to nothing. Pins sharing "NC" are not
 *  connected to each other, so these must never act as a net. */
export function isNoConnect(net: string | null | undefined): boolean {
  return !net || /^(NC|N\/C|N\.C\.?|NO_?CONNECT|UNCONNECTED|\(null\))$/i.test(net.trim());
}

export type ComponentKind =
  'resistor' | 'capacitor' | 'inductor' | 'ferrite' | 'diode' | 'transistor' | 'fuse'
  | 'connector' | 'ic' | 'testpoint' | 'crystal' | 'unknown';

const KIND_BY_PREFIX: [RegExp, ComponentKind][] = [
  [/^P?(TP|TEST)\d*/i, 'testpoint'],
  [/^P?(FB|FL)\d/i, 'ferrite'],
  [/^P?(DZ|D|LED)\d/i, 'diode'],
  [/^P?R[NP]?\d/i, 'resistor'],
  [/^P?(EC|TC|C)\d/i, 'capacitor'],
  [/^P?L\d/i, 'inductor'],
  [/^P?Q\d/i, 'transistor'],
  [/^P?F\d/i, 'fuse'],
  [/^P?(J|CN|CON)\w*\d/i, 'connector'],
  [/^P?(X|Y)\d/i, 'crystal'],
  [/^P?U\w*\d/i, 'ic'],
];

/** Component kind from the refdes prefix. A convention, so INFERRED. */
export function componentKind(refdes: string): ComponentKind {
  for (const [re, kind] of KIND_BY_PREFIX) if (re.test(refdes)) return kind;
  return 'unknown';
}

export interface StoredReference {
  kind: 'diode' | 'voltage';
  /** Volts; null for OL. */
  volts: number | null;
  open: boolean;
  raw: string;
  source: string;
}

export interface PinView {
  partIndex: number;
  pinIndex: number;
  refdes: string;
  pin: string;
  number: string | null;
  name: string | null;
  net: string | null;
  signalClass: SignalClass;
  ground: boolean;
  side: 'top' | 'bottom';
  /** Board coordinates in mils, as the parser placed them. */
  x: number;
  y: number;
  references: StoredReference[];
}

export interface ComponentView {
  partIndex: number;
  refdes: string;
  kind: ComponentKind;
  value: string | null;
  partNumber: string | null;
  package: string | null;
  description: string | null;
  side: Part['side'];
  positionInferred: boolean;
  pins: PinView[];
}

function pinReferences(board: BoardData, pin: Pin): StoredReference[] {
  const out: StoredReference[] = [];
  if (pin.diode && pin.diode.kind !== 'none') {
    out.push({
      kind: 'diode', open: pin.diode.kind === 'open', raw: pin.diode.raw,
      volts: pin.diode.kind === 'value' && pin.diode.mv != null ? pin.diode.mv / 1000 : null,
      source: 'diode reading stored in the board file',
    });
  }
  const v = pin.net ? board.netVoltages?.get(pin.net) : undefined;
  if (v) out.push({ kind: 'voltage', open: false, raw: v.raw, volts: v.volts, source: 'voltage stored in the board file (power state not stated)' });
  return out;
}

export function pinView(board: BoardData, partIndex: number, pinIndex: number): PinView | null {
  const part = board.parts[partIndex];
  const pin = part?.pins[pinIndex];
  if (!pin) return null;
  const net = isNoConnect(pin.net) ? null : pin.net;
  return {
    partIndex, pinIndex, refdes: part.name, pin: pinDisplayId(pin, pinIndex),
    number: pin.number || null, name: pin.name || null,
    net, signalClass: signalClass(net), ground: isGroundNet(net),
    side: pin.side, x: pin.position.x, y: pin.position.y,
    references: pinReferences(board, pin),
  };
}

export function componentView(board: BoardData, partIndex: number): ComponentView | null {
  const part = board.parts[partIndex];
  if (!part) return null;
  return {
    partIndex, refdes: part.name, kind: componentKind(part.name),
    value: part.meta?.value || null,
    partNumber: part.meta?.serial || null,
    package: part.meta?.package || null,
    description: part.meta?.description || null,
    side: part.side,
    positionInferred: part.placementInferred === true,
    pins: part.pins.map((_, i) => pinView(board, partIndex, i)!),
  };
}

export interface NetView {
  net: string;
  signalClass: SignalClass;
  ground: boolean;
  description: string | null;
  pinCount: number;
  /** Members grouped by component, in board order. */
  components: { partIndex: number; refdes: string; kind: ComponentKind; pinIndices: number[] }[];
}

export function netView(board: BoardData, net: string): NetView | null {
  if (isNoConnect(net)) return null;
  const n = board.nets.get(net);
  if (!n) return null;
  const byPart = new Map<number, number[]>();
  for (const { partIndex, pinIndex } of n.pinIndices) {
    const list = byPart.get(partIndex);
    if (list) list.push(pinIndex); else byPart.set(partIndex, [pinIndex]);
  }
  return {
    net, signalClass: signalClass(net), ground: isGroundNet(net),
    description: board.netDescriptions?.get(net) ?? null,
    pinCount: n.pinIndices.length,
    components: [...byPart].map(([partIndex, pinIndices]) => ({
      partIndex, pinIndices, refdes: board.parts[partIndex].name, kind: componentKind(board.parts[partIndex].name),
    })),
  };
}

export interface CopperView { traces: number; vias: number; surfaces: number; layers: string[]; hasCopper: boolean }

/** Copper the file stores under this net's name: physical geometry, reported
 *  apart from net membership. `hasCopper` says whether the file has any. */
export function copperView(board: BoardData, net: string): CopperView {
  const layers = new Set<number>();
  let traces = 0, vias = 0, surfaces = 0;
  for (const t of board.traces ?? []) if (t.net === net) { traces++; if (t.layer != null) layers.add(t.layer); }
  for (const v of board.vias ?? []) if (v.net === net) vias++;
  for (const s of board.surfaces ?? []) if (s.net === net) { surfaces++; if (s.layer != null) layers.add(s.layer); }
  return {
    traces, vias, surfaces,
    layers: [...layers].sort((a, b) => a - b).map(i => board.layerNames?.[i] ?? `Layer ${i + 1}`),
    hasCopper: (board.traces?.length ?? 0) + (board.vias?.length ?? 0) + (board.surfaces?.length ?? 0) > 0,
  };
}

export interface BoardSource {
  fileName: string;
  sha256: string | null;
  format: string;
  formatVersion: string | null;
}

/** What this file cannot tell, stated once per board. */
export function boardLimits(board: BoardData): string[] {
  const out = ['Pins on one net are connected; the file does not say which way the signal goes, when, or at what voltage.'];
  if (!board.parts.some(p => p.meta?.value || p.meta?.serial)) out.push('This file carries no component values or part numbers.');
  if ((board.traces?.length ?? 0) === 0) out.push('This file carries no trace copper; only net membership is known.');
  if (!board.diodeReference) out.push('This file carries no diode readings.');
  if (!board.netVoltages?.size) out.push('This file carries no reference voltages.');
  if (board.parts.some(p => p.placementInferred)) out.push('Some component positions were recovered from routing and are inferred.');
  return out;
}

/**
 * Whole-board export in Circuit Sequencer's reviewed-ledger shape
 * (`build_circuit_graph.py` input plus `net_hyperedges`). Pin names repeat the
 * file's; duplicate refdes (multi-board packs) are listed in `warnings` since
 * the ledger keys components by refdes.
 */
export function buildLedger(board: BoardData, source: BoardSource) {
  const cite = `${source.fileName}${source.sha256 ? ` sha256:${source.sha256.slice(0, 16)}` : ''}`;
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  const components = board.parts.flatMap((_, i) => {
    const c = componentView(board, i)!;
    if (seen.has(c.refdes)) { duplicates.add(c.refdes); return []; }
    seen.add(c.refdes);
    return [{
      id: c.refdes, refdes: c.refdes, kind: c.kind, kind_basis: 'refdes prefix (inferred)',
      value: c.value, part_number: c.partNumber, package: c.package, side: c.side,
      source_evidence: cite,
      pins: c.pins.map(p => ({
        name: p.pin, net: p.net ?? 'UNCONNECTED', signal_class: p.signalClass, board_xy: [p.x, p.y],
        ...Object.fromEntries(p.references.map(r => [r.kind === 'diode' ? 'diode_reading' : 'voltage', r.raw])),
      })),
    }];
  });
  const net_hyperedges = [...board.nets.keys()].sort().flatMap(name => {
    const n = netView(board, name);
    if (!n || n.pinCount < 2) return [];
    const members = n.components.flatMap(c => c.pinIndices.map(pi => ({ component: c.refdes, pin: pinDisplayId(board.parts[c.partIndex].pins[pi], pi) })));
    return [{ net_exact: name, signal_class: n.signalClass, evidence_type: 'boardview_pin_net', member_count: members.length, members }];
  });
  return {
    title: source.fileName,
    source_files: [source.fileName],
    source: { ...source, coordinate_units: 'mil', parser: 'iRepairLab BV' },
    components, net_hyperedges,
    warnings: duplicates.size ? [`Refdes used more than once, first kept: ${[...duplicates].slice(0, 20).join(', ')}`] : [],
    limitations: boardLimits(board),
  };
}
