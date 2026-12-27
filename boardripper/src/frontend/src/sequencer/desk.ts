/**
 * What the Service Desk already knows about the ticket: how the device behaves
 * and the readings typed at the desk. They join the case as readings with an
 * id that starts with "desk-", are never sent back, and are replaced whenever
 * the ticket is read again, so a correction made at the desk arrives here.
 */
import { JUDGEMENT_LABEL, KIND_LABEL, parseReading, POWER_LABEL, UNPOWERED_KINDS, type Judgement, type Measurement, type MeasurementKind, type PowerState } from './measurements';

export interface DeskReading {
  id: number; kind: string; point: string; net: string; component: string; reading: string; unit: string;
  reference: string; reference_source: string; power_state: string; instrument: string; classification: string;
  phase: string; note: string; actor: string; at: string;
}

export const BENCH_LABEL = {
  symptoms: 'Symptoms', power: 'Power', charging: 'Charging', current: 'Current drawn', known_damage: 'Known damage',
  earlier_repairs: 'Earlier repairs', suspected_area: 'Suspected area', seen: 'Seen at the bench',
} as const;
export type Bench = Partial<Record<keyof typeof BENCH_LABEL, string>>;

const DESK = 'desk-';
export const isDeskReading = (m: Pick<Measurement, 'id'>): boolean => m.id.startsWith(DESK);

/** Readings this app has a rule for. Anything else is counted, not guessed at. */
export function deskMeasurements(list: readonly DeskReading[]): { readings: Measurement[]; skipped: number } {
  const readings: Measurement[] = [];
  for (const r of list) {
    const kind = r.kind as MeasurementKind;
    if (!(r.kind in KIND_LABEL) || !(r.power_state in POWER_LABEL)) continue;
    // A reading after a repair describes a different board state than the fault.
    if (r.phase === 'after') continue;
    if (UNPOWERED_KINDS.has(kind) && r.power_state !== 'isolated_unpowered') continue;
    // The desk always means the unit it shows; without one, "412" in diode mode would be read as millivolts.
    const reading = parseReading(/[a-zµΩ]\s*$/i.test(r.reading) ? r.reading : `${r.reading}${r.unit}`, kind);
    if (!reading) continue;
    const at = /^([A-Z]{1,5}\d+[A-Z]?)(?:\.([A-Z0-9]+))?$/i.exec(r.point.trim());
    const refdes = at?.[1].toUpperCase() ?? (r.component.trim().toUpperCase() || null);
    if (!r.net && !refdes) continue;
    const source = r.reference_source.trim();
    const ref = source ? parseReading(r.reference, kind) : null;
    readings.push({
      id: `${DESK}${r.id}`, at: r.at, kind, refdes, pin: at?.[2] ?? null, net: r.net || null, reading: { ...reading, raw: r.reading },
      powerState: r.power_state as PowerState, meterMode: r.instrument || KIND_LABEL[kind], groundReference: null, setup: null,
      reference: ref ? { value: ref.value, open: ref.open, raw: r.reference, source } : null,
      technician: r.actor || null, note: [r.note, 'From the ticket'].filter(Boolean).join('. '),
      judgement: r.classification in JUDGEMENT_LABEL ? r.classification as Judgement : null, boardFile: null, boardSha256: null,
    });
  }
  return { readings, skipped: list.length - readings.length };
}

/** Desk readings replaced by the current ones; readings taken here untouched. */
export function mergeDesk(own: readonly Measurement[], desk: readonly Measurement[]): Measurement[] {
  return [...desk, ...own.filter(m => !isDeskReading(m))];
}
