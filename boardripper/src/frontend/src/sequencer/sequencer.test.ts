import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildNets, type BoardData, type Part } from '../parsers/types';
import { parseXZZ, parseXzzTailAnnotations } from '../parsers/xzz-parser';
import { parseBoardFile } from '../parsers';
import { boardLimits, buildLedger, componentView, copperView, isNoConnect, netView, pinView } from './board-model';
import { findPath, seriesBridges } from './graph';
import { difference, measurementProblems, parseReading, type Measurement, type MeasurementDraft, type MeasurementKind, type PowerState } from './measurements';
import { conflicts, investigate } from './diagnose';
import { fromImported, newCase, sameBoard, toSchemaCase, validateSchemaCase } from './repair-case';
import { buildReport } from './report';
import { deskMeasurements, mergeDesk, type DeskReading } from './desk';
import { findOnBoard } from './reading-store';
import { deskOrigin, parseTicketLink } from './ticket-link';
import { chargingSequence, findCharger } from './charging';

const REPO = path.resolve(__dirname, '../../../../..');
const bytes = (p: string) => { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

type P = [ref: string, nets: string[], value?: string];
function board(parts: P[], extra: Partial<BoardData> = {}): BoardData {
  const list: Part[] = parts.map(([name, nets, value], i) => ({
    name, side: 'top', type: 'smd', origin: { x: i * 100, y: 0 }, bounds: { minX: i * 100, minY: 0, maxX: i * 100 + 50, maxY: 50 },
    meta: value ? { value } : undefined,
    pins: nets.map((net, k) => ({ name: '', number: String(k + 1), position: { x: i * 100 + k * 20, y: 0 }, radius: 5, side: 'top', net })),
  }));
  return { format: 'TEST', outline: [], nails: [], parts: list, nets: buildNets(list), bounds: { minX: 0, minY: 0, maxX: 5000, maxY: 100 }, ...extra };
}
const RAIL = board([
  ['U1', ['PP_MAIN', 'PP_CORE', 'GND', 'NC', 'NC']], ['C1', ['PP_MAIN', 'GND']], ['L1', ['PP_MAIN', 'PP_SYS']],
  ['R1', ['PP_SYS', 'PP_IN']], ['J1', ['PP_IN', 'GND', 'NC']], ['C9', ['PP_MAIN', 'PP_AC']], ['TP1', ['PP_CORE']],
]);
let seq = 0;
const reading = (net: string, kind: MeasurementKind, text: string, powerState: PowerState = kind === 'voltage' ? 'standby' : 'isolated_unpowered', extra: Partial<Measurement> = {}): Measurement => ({
  id: `m${++seq}`, at: `2026-12-23T00:00:${String(seq % 60).padStart(2, '0')}.000Z`, kind, refdes: 'C1', pin: '1', net, reading: parseReading(text, kind)!, powerState,
  meterMode: kind, groundReference: 'C1.2', setup: null, reference: null, technician: null, note: null, boardFile: null, boardSha256: null, ...extra,
});

describe('board adapter', () => {
  it('keeps identity, nets and coordinates, and leaves missing fields null', () => {
    const c = componentView(RAIL, 2)!;
    expect(c).toMatchObject({ refdes: 'L1', kind: 'inductor', value: null, partNumber: null });
    expect(c.pins.map(p => [p.pin, p.net, p.x])).toEqual([['1', 'PP_MAIN', 200], ['2', 'PP_SYS', 220]]);
    expect(netView(RAIL, 'PP_MAIN')!.components.map(x => x.refdes)).toEqual(['U1', 'C1', 'L1', 'C9']);
  });
  it('does not treat unconnected pins as one net', () => {
    expect(isNoConnect('NC')).toBe(true);
    expect(netView(RAIL, 'NC')).toBeNull();
    expect(pinView(RAIL, 0, 3)!.net).toBeNull();
    expect(buildLedger(RAIL, { fileName: 'x', sha256: null, format: 'T', formatVersion: null }).net_hyperedges.map(n => n.net_exact)).not.toContain('NC');
  });
  it('reports copper apart from connectivity', () => {
    const b = board([['R1', ['A', 'B']]], { traces: [{ start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, width: 4, net: 'A', layer: 0 }], layerNames: ['TOP'], vias: [{ position: { x: 0, y: 0 }, diameter: 8, net: 'A', layers: [] }] });
    expect(copperView(b, 'A')).toEqual({ traces: 1, vias: 1, surfaces: 0, layers: ['TOP'], hasCopper: true });
    expect(copperView(b, 'B')).toMatchObject({ traces: 0, hasCopper: true });
    expect(copperView(RAIL, 'PP_MAIN').hasCopper).toBe(false);
  });
});

describe('raw XZZ (synthetic file)', () => {
  const file = path.join(REPO, 'tests/fixtures/synthetic_documented.pcb');
  const b = parseXZZ(bytes(file));
  it('reaches the adapter with components, pins and exact nets', () => {
    const u1 = componentView(b, b.parts.findIndex(p => p.name === 'U1'))!;
    expect(u1.pins.map(p => [p.pin, p.net])).toEqual([['1', 'PP_VDD_MAIN'], ['2', 'I2C0_SDA'], ['3', 'GND'], ['4', 'GND']]);
    expect(netView(b, 'PP_VDD_MAIN')!.components.map(c => c.refdes).sort()).toEqual(['C1', 'L1', 'R1', 'U1']);
    expect(copperView(b, 'PP_VDD_MAIN')).toMatchObject({ traces: 2, vias: 1 });
  });
  it('keeps distances: U1 pin 1 to pin 2 is 2 mm (78.74 mil)', () => {
    const [p1, p2] = componentView(b, b.parts.findIndex(p => p.name === 'U1'))!.pins;
    expect(Math.hypot(p1.x - p2.x, p1.y - p2.y)).toBeCloseTo(78.74, 1);
  });
  it('refuses damaged files', () => {
    expect(() => parseXZZ(bytes(file).slice(0, 60))).toThrow();
    return expect(parseBoardFile(new Uint8Array([1, 2, 3, 4]).buffer, 'x.pcb')).rejects.toThrow();
  });
  it('reads stored voltages and drops anything that is not a number', () => {
    const tail = new Uint8Array([...new TextEncoder().encode('XZZPCBv6v6555v6v6\n===电压\nPP3V3=3.3\nPP_A/PP_B=0v70\nPP5=5,1V\nPPX=high\n===信号\nPP3V3=main\n')]);
    const v = parseXzzTailAnnotations(tail).netVoltages;
    expect([...v].map(([n, x]) => [n, x.volts])).toEqual([['PP3V3', 3.3], ['PP_A', 0.7], ['PP_B', 0.7], ['PP5', 5.1]]);
  });
  it('labels stored readings with their source', () => {
    const x = board([['C1', ['PP3V3', 'GND']]], { netVoltages: new Map([['PP3V3', { raw: '3.3', volts: 3.3 }]]) });
    x.parts[0].pins[0].diode = { raw: '412', kind: 'value', mv: 412, source: 'xzz-pcb' };
    expect(pinView(x, 0, 0)!.references.map(r => [r.kind, r.volts])).toEqual([['diode', 0.412], ['voltage', 3.3]]);
    expect(boardLimits(x).join(' ')).not.toContain('no reference voltages');
  });
});

describe('real open-hardware board (Tomu FPGA, KiCad)', () => {
  it('builds views, ledger and an investigation on every net', async () => {
    const p = path.resolve(__dirname, '../../public/samples/tomu-fpga.kicad_pcb');
    const b = await parseBoardFile(bytes(p), 'tomu-fpga.kicad_pcb');
    const pins = b.parts.reduce((n, x) => n + x.pins.length, 0);
    const ledger = buildLedger(b, { fileName: 'tomu', sha256: null, format: b.format, formatVersion: null });
    expect(b.parts.length).toBeGreaterThan(20);
    expect(ledger.components.length + (ledger.warnings.length ? 1 : 0)).toBeGreaterThan(20);
    for (const [name, net] of b.nets) {
      if (isNoConnect(name)) continue;
      const v = netView(b, name)!;
      expect(v.components.reduce((n, c) => n + c.pinIndices.length, 0)).toBe(net.pinIndices.length);
      const inv = investigate(b, name, [])!;
      if (inv.next) expect(b.parts[inv.next.probe.partIndex].pins[inv.next.probe.pinIndex].net).toBe(name);
    }
    expect(pins).toBeGreaterThan(100);
  });
});

describe('graph', () => {
  it('lists in-line parts, not capacitors or ground', () => {
    expect(seriesBridges(RAIL, 'PP_MAIN').map(b => [b.refdes, b.farNet])).toEqual([['L1', 'PP_SYS']]);
  });
  it('finds the chain of parts between two nets', () => {
    expect(findPath(RAIL, 'PP_MAIN', 'PP_IN').hops!.map(h => h.refdes)).toEqual(['L1', 'R1']);
    expect(findPath(RAIL, 'PP_MAIN', 'PP_AC')).toEqual({ hops: null, limited: false });
    expect(findPath(RAIL, 'PP_MAIN', 'nope').hops).toBeNull();
    expect(findPath(RAIL, 'PP_MAIN', 'PP_IN', { maxNets: 1 }).limited).toBe(true);
  });
  it('never crosses ground', () => {
    const b = board([['R1', ['A', 'GND']], ['R2', ['GND', 'B']]]);
    expect(findPath(b, 'A', 'B').hops).toBeNull();
  });
});

describe('measurements', () => {
  it.each([
    ['3.28', 'voltage', 3.28], ['3.28V', 'voltage', 3.28], ['412mV', 'voltage', 0.412], ['412', 'diode_mode', 0.412], ['0.412', 'diode_mode', 0.412],
    ['4.7k', 'resistance', 4700], ['2M', 'resistance', 2e6], ['20m', 'resistance', 0.02], ['1,5', 'resistance', 1.5], ['120mA', 'current', 0.12], ['24MHz', 'frequency', 24e6],
  ] as const)('reads %s in %s', (text, kind, value) => expect(parseReading(text, kind)!.value).toBeCloseTo(value, 9));
  it('reads OL only where a meter shows it, and rejects the rest', () => {
    expect(parseReading('OL', 'diode_mode')).toMatchObject({ open: true, value: null });
    for (const [t, k] of [['OL', 'voltage'], ['abc', 'voltage'], ['-5', 'resistance'], ['', 'voltage'], ['1.2.3', 'voltage']] as const) expect(parseReading(t, k)).toBeNull();
  });
  const draft: MeasurementDraft = { kind: 'resistance', refdes: 'C1', pin: '1', net: 'PP_MAIN', text: '12', powerState: 'isolated_unpowered', meterMode: '', groundReference: null, setup: null, reference: null, technician: null, note: null };
  it('blocks ohms, continuity and diode mode on a powered board', () => {
    expect(measurementProblems(draft)).toEqual([]);
    for (const kind of ['resistance', 'continuity', 'diode_mode'] as const) expect(measurementProblems({ ...draft, kind, powerState: 'running' })).toHaveLength(1);
  });
  it('needs a ground for volts, a setup for a scope and a source for a reference', () => {
    expect(measurementProblems({ ...draft, kind: 'voltage', powerState: 'running' })[0]).toMatch(/ground/i);
    expect(measurementProblems({ ...draft, kind: 'waveform', text: 'square', powerState: 'running' })[0]).toMatch(/setup/i);
    expect(measurementProblems({ ...draft, reference: { value: 1, open: false, raw: '1', source: ' ' } })[0]).toMatch(/source/i);
    expect(measurementProblems({ ...draft, net: null, refdes: null })[0]).toMatch(/pin or a net/);
  });
  it('states the difference with a reference and never a verdict', () => {
    const ref = (value: number | null) => ({ value, open: value == null, raw: '', source: 'board file' });
    const d = (text: string, value: number | null) => difference(parseReading(text, 'diode_mode')!, ref(value), 'diode_mode');
    expect([d('0.02', 0.412), d('412', 0.412), d('0.5', 0.412), d('OL', 0.412), d('OL', null)]).toEqual([
      '0.392 V below the reference 0.412 V', 'Same as the reference 0.412 V', '0.088 V above the reference 0.412 V', 'Different from the reference 0.412 V', 'Same as the reference OL']);
    expect(difference(parseReading('0.02', 'diode_mode')!, null, 'diode_mode')).toBeNull();
  });
  it('needs something to compare with for "OK" and "Not close", not for "Looks shorted"', () => {
    for (const judgement of ['normal', 'abnormal'] as const) {
      expect(measurementProblems({ ...draft, judgement })[0]).toMatch(/no reference/);
      expect(measurementProblems({ ...draft, judgement, note: 'Same as board 7' })).toEqual([]);
    }
    expect(measurementProblems({ ...draft, judgement: 'short_suspected' })).toEqual([]);
  });
});

describe('where a saved reading is on the board', () => {
  const b = board([['J10000', ['GND', 'SENSE_P']], ['C1', ['SENSE_P', 'GND']], ['R7', ['A', 'B']], ['R7', ['A', 'B']]]);
  const at = (x: object) => findOnBoard(b, 'a.brd', { refdes: null, pin: null, net: null, boardFile: 'a.brd', ...x });
  it('finds the pin, the part or the net, also from a ticket that writes in small letters', () => {
    expect(at({ refdes: 'J10000', pin: '2', net: 'SENSE_P' })).toEqual({ partIndex: 0, pinIndex: 1 });
    expect(at({ refdes: 'j10000', pin: '2', net: 'sense_p', boardFile: null })).toEqual({ partIndex: 0, pinIndex: 1 });
    expect(at({ refdes: 'C1' })).toEqual({ partIndex: 1, pinIndex: null });
    expect(at({ net: 'SENSE_P' })).toEqual({ net: 'SENSE_P' });
  });
  it('does not guess', () => {
    expect(at({ refdes: 'J10000', pin: '2', net: 'SENSE_P', boardFile: 'b.brd' })).toBeNull();
    expect(at({ refdes: 'J10000', pin: '2', net: 'GND' })).toBeNull();
    expect(at({ refdes: 'J10000', pin: '9', net: 'SENSE_P' })).toBeNull();
  });
  it('tells two parts with the same name apart by their place, and shows only the net without it', () => {
    expect(at({ refdes: 'R7', pin: '1', net: 'A', spot: { part: 3, pin: 0 } })).toEqual({ partIndex: 3, pinIndex: 0 });
    expect(at({ refdes: 'R7', pin: '1', net: 'A' })).toEqual({ net: 'A' });
    expect(at({ refdes: 'J10000', pin: '2', net: 'SENSE_P', spot: { part: 1, pin: 0 } }), 'a wrong place is not believed').toEqual({ partIndex: 0, pinIndex: 1 });
  });
});

describe('investigation', () => {
  const text = (i: ReturnType<typeof investigate>) => JSON.stringify(i);
  it('starts unpowered and gives no expected value without a source', () => {
    const i = investigate(RAIL, 'PP_MAIN', [])!;
    expect(i.next).toMatchObject({ kind: 'resistance', powerState: 'isolated_unpowered', reference: null, probe: { refdes: 'C1', pin: '1' } });
    expect(i.next!.ground).toMatchObject({ refdes: 'C1', pin: '2' });
    expect(i.next!.safety.join(' ')).toMatch(/battery/i);
    expect(i.hypotheses).toEqual([]);
  });
  it('low ohms: hypotheses only, then the other side of the in-line part', () => {
    const i = investigate(RAIL, 'PP_MAIN', [reading('PP_MAIN', 'resistance', '0.4')])!;
    expect(i.hypotheses.every(h => h.evidence === 'HYPOTHESIS')).toBe(true);
    expect(i.next!.probe).toMatchObject({ net: 'PP_SYS', refdes: 'R1' });
    expect(i.shuntBranches.map(b => b.refdes)).toEqual(['C1']);
  });
  it('changes with each reading: no voltage → ohms → supply side', () => {
    const v = reading('PP_MAIN', 'voltage', '0');
    expect(investigate(RAIL, 'PP_MAIN', [v])!.next).toMatchObject({ kind: 'resistance' });
    const after = investigate(RAIL, 'PP_MAIN', [v, reading('PP_MAIN', 'resistance', '4.7k')])!;
    expect(after.next).toMatchObject({ kind: 'voltage', probe: { net: 'PP_SYS' } });
    expect(after.hypotheses.map(h => h.id)).not.toContain('h-short');
  });
  it('compares only with a cited reference', () => {
    const ref = { value: 0.4, open: false, raw: '0.400', source: 'known-good board' };
    const find = (t: string) => investigate(RAIL, 'PP_MAIN', [reading('PP_MAIN', 'diode_mode', t, undefined, { reference: ref })])!;
    expect(find('0.41').findings.some(f => /close to the reference/.test(f.statement))).toBe(true);
    expect(find('0.05').hypotheses.map(h => h.id)).toContain('h-shunt');
    expect(find('OL').hypotheses.map(h => h.id)).toContain('h-openpath');
  });
  it('flags readings that disagree and asks to repeat', () => {
    const a = reading('PP_MAIN', 'resistance', '0.5'), b = reading('PP_MAIN', 'resistance', '900');
    expect(conflicts([a, b])).toHaveLength(1);
    const i = investigate(RAIL, 'PP_MAIN', [a, b])!;
    expect(i.findings.some(f => f.evidence === 'CONFLICTED')).toBe(true);
    expect(i.next!.purpose).toMatch(/disagree/);
  });
  it('ignores readings on other nets and unknown topology', () => {
    expect(investigate(RAIL, 'PP_CORE', [reading('PP_MAIN', 'resistance', '0.1')])!.hypotheses).toEqual([]);
    expect(investigate(RAIL, 'NOT_THERE', [])).toBeNull();
    expect(investigate(RAIL, 'GND', [])!.next).toBeNull();
  });
  it('never advises injection or names a faulty part', () => {
    for (const ms of [[], [reading('PP_MAIN', 'resistance', '0.1')], [reading('PP_MAIN', 'voltage', '0')], [reading('PP_MAIN', 'diode_mode', 'OL')]])
      expect(text(investigate(RAIL, 'PP_MAIN', ms))).not.toMatch(/inject|bypass|is faulty|is defective|replace/i);
  });
});

describe('repair case', () => {
  const c = newCase({ symptom: 'No power', family: 'laptop', board: { fileName: 'a.pcb', sha256: 'ab', format: 'XZZ' }, measurements: [reading('PP_MAIN', 'resistance', '0.4')], claims: [{ id: 'C1', at: '', statement: '<b>x</b>', evidence: 'CONFLICTED', basis: '', author: 'technician' }] });
  it('exports the Circuit Sequencer schema and reads its own export back', () => {
    const s = toSchemaCase(c);
    expect(validateSchemaCase(s)).toEqual([]);
    expect(s.claims[0].evidence_class).toBe('UNKNOWN_CONFLICTED');
    expect(fromImported(JSON.parse(JSON.stringify(s)))).toMatchObject({ id: c.id, symptom: 'No power', measurements: [{ net: 'PP_MAIN' }] });
  });
  it('carries the judgement of the technician, and takes no unknown one from a file', () => {
    const j = newCase({ ...c, measurements: [{ ...c.measurements[0], judgement: 'short_suspected' }] });
    const s = JSON.parse(JSON.stringify(toSchemaCase(j)));
    expect(fromImported(s).measurements[0].judgement).toBe('short_suspected');
    s.irepairlab.measurements[0].judgement = 'dead';
    expect(fromImported(s).measurements).toEqual([]);
  });
  it('rejects broken files', () => {
    expect(() => fromImported({})).toThrow(/Not a valid repair case/);
    expect(validateSchemaCase({ ...toSchemaCase(c), sources: [] }).length).toBe(0); // no source-backed claims
    expect(validateSchemaCase({ ...toSchemaCase(c), claims: [{ claim_id: 'x', statement: 'y', evidence_class: 'SOURCE_VERIFIED', source_ids: ['S9'] }] })).toHaveLength(1);
  });
  it('tells board files apart', () => {
    expect(sameBoard(c.board!, { fileName: 'renamed.pcb', sha256: 'ab', format: 'XZZ' })).toBe(true);
    expect(sameBoard(c.board!, { fileName: 'a.pcb', sha256: 'cd', format: 'XZZ' })).toBe(false);
  });
  it('writes a report with escaped text and no invented values', () => {
    const html = buildReport(c, [investigate(RAIL, 'PP_MAIN', c.measurements)!], []);
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain('reference not provided');
  });
});

describe('ticket link', () => {
  const grant = 'g'.repeat(43);
  it('takes desk and grant from the fragment only', () => {
    expect(parseTicketLink('?ticket=irl-2026-0001', `#desk=https://desk.example/x&grant=${grant}`)).toEqual({ ticket: 'IRL-2026-0001', desk: 'https://desk.example', grant });
    expect(parseTicketLink(`?ticket=IRL-2026-0001&desk=https://evil.example&grant=${grant}`, '')).toEqual({ ticket: 'IRL-2026-0001', desk: null, grant: null });
    expect(parseTicketLink('?ticket=<script>', '')).toBeNull();
    expect(parseTicketLink('', '')).toBeNull();
  });
  it('accepts https desks only', () => {
    expect(deskOrigin('http://desk.example')).toBeNull();
    expect(deskOrigin('javascript:alert(1)')).toBeNull();
    expect(deskOrigin('https://a:b@desk.example')).toBeNull();
    expect(deskOrigin('http://localhost:8787')).toBe('http://localhost:8787');
  });
});

describe('what the desk sends', () => {
  const r = (x: Partial<DeskReading>): DeskReading => ({ id: 1, kind: 'resistance', point: 'C1.1', net: 'PP1', component: '', reading: '0.4', unit: 'Ω', reference: '', reference_source: '', power_state: 'isolated_unpowered', instrument: 'C09', classification: '', phase: 'diagnosis', note: '', actor: 'Tech A', at: '2026-12-24T00:00:00.000Z', ...x });
  it('turns typed readings into case readings and keeps the desk unit', () => {
    const { readings, skipped } = deskMeasurements([r({}), r({ id: 2, kind: 'diode_mode', reading: '12', unit: 'V' }), r({ id: 3, kind: 'voltage', power_state: 'running', reading: '3290 mV', point: 'TP near coil', component: 'l7' }), r({ id: 4, reading: 'OL' })]);
    expect(skipped).toBe(0);
    expect(deskMeasurements([r({ classification: 'short_confirmed' }), r({ classification: 'odd' })]).readings.map(m => m.judgement)).toEqual(['short_confirmed', null]);
    expect(readings.map(m => [m.id, m.refdes, m.pin, m.reading.value, m.reading.open])).toEqual([['desk-1', 'C1', '1', 0.4, false], ['desk-2', 'C1', '1', 12, false], ['desk-3', 'L7', null, 3.29, false], ['desk-4', 'C1', '1', null, true]]);
  });
  it('leaves out what it has no rule for, and readings after a repair', () => {
    expect(deskMeasurements([r({ kind: 'thermal', reading: '60', unit: '°C' }), r({ phase: 'after' }), r({ power_state: 'running' }), r({ point: 'somewhere', net: '' }), r({ reading: 'about 1' })])).toEqual({ readings: [], skipped: 5 });
  });
  it('replaces desk readings on the next look, never the ones taken here', () => {
    const a = deskMeasurements([r({ reading: '4' })]).readings, b = deskMeasurements([r({ id: 9, reading: '0.4' })]).readings;
    const own = { ...a[0], id: 'mabc' };
    expect(mergeDesk([...a, own], b).map(m => m.id)).toEqual(['desk-9', 'mabc']);
  });
  it('reads the part and net to show', () => {
    expect(parseTicketLink('?ticket=IRL-2026-0001&part=C1&net=PP1', '')).toMatchObject({ part: 'C1', net: 'PP1' });
  });
});

describe('charging', () => {
  it('uses the generated copy of the skill code, in sync', () => {
    execFileSync('node', ['scripts/sync-charging-core.mjs', '--check'], { cwd: path.resolve(__dirname, '../..') });
  });
  it('needs a charger with a checked pin map', () => {
    expect(findCharger(RAIL)).toBeNull();
    expect(chargingSequence(RAIL, 'x', 19)).toHaveProperty('error');
  });
  it('BQ24780S: calculates from resistor values, says where each value comes from, keeps steps and checks apart', () => {
    // [ref, value, {pin number: net}] — a synthetic circuit, same as the skill's own self-test
    const parts: [string, string, Record<number, string>][] = [
      ['PJ2', 'JACK', { 1: 'VA', 2: 'GND' }], ['PR31', '866K_1%', { 1: 'VA', 2: 'ACDET' }], ['PR211', '137K_1%', { 1: 'ACDET', 2: 'GND' }],
      ['PU1', 'BQ24780SRUYR', { 1: '+VIN', 2: 'N_ACP', 4: 'ACDRV', 5: 'ACIN', 6: 'ACDET', 11: 'MBDATA', 12: 'MBCLK', 18: 'BATDRV', 19: 'BAT-V', 20: 'CHG', 21: 'ILIM', 23: 'DL', 24: 'REGN', 26: 'DH', 27: 'LX', 28: 'VCC' }],
      ['PR39', '100K', { 1: 'REGN', 2: 'ACIN' }], ['PR40', '100K', { 1: 'ACIN', 2: 'GND' }], ['PR3', '0.01_1%', { 1: 'N_ACP', 2: '+VIN' }],
      ['PQ30', 'FET', { 4: 'DH', 5: '+VIN', 1: 'LX' }], ['PQ29', 'FET', { 4: 'DL', 5: 'LX', 1: 'GND' }], ['PL5', '6.8uH', { 1: 'LX', 2: 'CHG' }],
      ['PR209', '0.01_1%', { 1: 'CHG', 2: 'BAT-V' }], ['PJ1', 'BATT', { 7: 'BAT-V', 3: 'BD', 4: 'BC' }],
    ];
    const b = board(parts.map(([r, v, n]) => [r, Object.values(n), v]));
    parts.forEach(([, , n], i) => Object.keys(n).forEach((k, j) => { b.parts[i].pins[j].number = k; }));
    expect(findCharger(b)).toBe('PU1');
    const out = chargingSequence(b, 'x', 19);
    if (!('result' in out)) throw new Error(out.error);
    expect(out.result.steps[1].expect).toMatch(/2\.6 V/); // 19 x 137 / 1003
    expect(out.result.checks.length).toBeGreaterThan(5);
    expect(out.result.checks.every(c => ['calc', 'chip', 'name', 'general'].includes(c.src))).toBe(true);
    expect(out.result.checks.some(c => c.src === 'calc')).toBe(true);
  });
});

describe('large board', () => {
  it('answers a tap quickly with 6,000 parts and a 9,000-pin ground', () => {
    const parts: P[] = [];
    for (let i = 0; i < 3000; i++) parts.push([`C${i}`, [`N${i % 1500}`, 'GND']], [`R${i}`, [`N${i % 1500}`, `N${(i + 1) % 1500}`]]);
    for (let i = 0; i < 6; i++) parts.push([`U${i}`, Array.from({ length: 1000 }, (_, k) => k % 2 ? 'GND' : `N${k % 1500}`)]);
    const b = board(parts);
    const t0 = performance.now();
    netView(b, 'GND'); componentView(b, 6000); investigate(b, 'N10', []); findPath(b, 'N0', 'N700');
    const ms = performance.now() - t0;
    console.info(`[sequencer] large board tap: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(1000);
  });
});

// Runs the original Python tools on the same synthetic file. Set
// CIRCUIT_SEQUENCER_DIR to a checkout of the Circuit Sequencer repository.
const SEQ = process.env.CIRCUIT_SEQUENCER_DIR;
describe.skipIf(!SEQ)('parity with Circuit Sequencer (Python)', () => {
  const py = (script: string, args: string[]) => execFileSync('python3', [path.join(SEQ!, 'circuit-sequencer/scripts', script), ...args], { encoding: 'utf8' });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'seq-'));
  // One deliberate difference: the Python tool keeps "NC" as if it were a net.
  it('gives the same components, pins and net membership as extract_boardview.py', () => {
    const file = path.join(REPO, 'tests/fixtures/synthetic_documented.pcb');
    execFileSync('node', [path.join(REPO, 'boardviewer/scripts/parse_pcb.js'), file, path.join(tmp, 'raw.json')]);
    py('extract_boardview.py', [path.join(tmp, 'raw.json'), '--out-dir', tmp]);
    const want = JSON.parse(fs.readFileSync(path.join(tmp, 'trace_ledger.auto.json'), 'utf8'));
    const got = buildLedger(parseXZZ(bytes(file)), { fileName: 'f', sha256: null, format: 'XZZ', formatVersion: null });
    const pins = (l: { components: { refdes: string; pins: { name: string; net: string; signal_class: string }[] }[] }) =>
      Object.fromEntries(l.components.map(c => [c.refdes, c.pins.map(p => [p.name, p.net === 'NC' ? 'UNCONNECTED' : p.net, p.signal_class])]).sort());
    expect(pins(got)).toEqual(pins(want));
    const edges = (l: { net_hyperedges: { net_exact: string; members: { component: string; pin: string }[] }[] }) =>
      Object.fromEntries(l.net_hyperedges.filter(n => n.net_exact !== 'NC').map(n => [n.net_exact, n.members.map(m => `${m.component}.${m.pin}`).sort()]));
    expect(edges(got)).toEqual(edges(want));
  });
  it('writes a case manage_repair_case.py accepts', () => {
    const p = path.join(tmp, 'case.json');
    fs.writeFileSync(p, JSON.stringify(toSchemaCase(newCase({ symptom: 'No charge', measurements: [reading('PP_MAIN', 'diode_mode', 'OL')] }))));
    expect(JSON.parse(py('manage_repair_case.py', ['validate', p])).status).toBe('PASS');
  });
});
