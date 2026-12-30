/**
 * Technician measurements: what is recorded, how a typed reading is read, and
 * the safety gates. The gates follow
 * circuit-sequencer/scripts/build_diagnostic_plan.py: resistance, continuity
 * and diode mode need an isolated, discharged board; voltage needs a ground
 * reference; current, ripple and waveforms need the setup written down.
 */
export type MeasurementKind =
  'voltage' | 'resistance' | 'diode_mode' | 'continuity' | 'current' | 'frequency' | 'waveform' | 'visual';

export type PowerState =
  'isolated_unpowered' | 'standby' | 'battery_only' | 'adapter_only' | 'power_key_pressed' | 'boot_attempt' | 'running' | 'charging';

export const KIND_LABEL: Record<MeasurementKind, string> = {
  voltage: 'Voltage (DC)', resistance: 'Resistance', diode_mode: 'Diode mode', continuity: 'Continuity',
  current: 'Current', frequency: 'Frequency', waveform: 'Oscilloscope', visual: 'Visual / note',
};
export const KIND_UNIT: Record<MeasurementKind, string> = {
  voltage: 'V', resistance: 'Ω', diode_mode: 'V', continuity: 'Ω', current: 'A', frequency: 'Hz', waveform: '', visual: '',
};
export const POWER_LABEL: Record<PowerState, string> = {
  isolated_unpowered: 'Battery and all power disconnected, rails discharged',
  standby: 'Powered, standby', battery_only: 'Battery only', adapter_only: 'Adapter / supply only',
  power_key_pressed: 'Power key pressed', boot_attempt: 'Boot attempt', running: 'Running', charging: 'Charging',
};

export const UNPOWERED_KINDS: ReadonlySet<MeasurementKind> = new Set(['resistance', 'continuity', 'diode_mode']);
const NEEDS_SETUP: ReadonlySet<MeasurementKind> = new Set(['current', 'frequency', 'waveform']);
const NUMERIC: ReadonlySet<MeasurementKind> = new Set(['voltage', 'resistance', 'diode_mode', 'continuity', 'current', 'frequency']);

export interface Reading { raw: string; value: number | null; open: boolean }

const PREFIX: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6 };

/**
 * Read a typed value into base units: "3.28", "3.28V", "412mV", "12k", "4.7M",
 * "OL". A bare number above 10 in diode mode is millivolts, the way meters
 * show it. Returns null when it is not a reading.
 */
export function parseReading(text: string, kind: MeasurementKind): Reading | null {
  const raw = text.trim();
  if (!raw) return null;
  if (!NUMERIC.has(kind)) return { raw, value: null, open: false };
  if (/^(OL|O\.L\.?|OPEN|∞)$/i.test(raw)) return kind === 'voltage' || kind === 'current' || kind === 'frequency' ? null : { raw, value: null, open: true };
  const m = /^([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*([pnuµμmkKM]?)\s*(V|A|Hz|Ω|Ω|ohms?|R)?$/i.exec(raw);
  if (!m) return null;
  let value = Number(m[1].replace(',', '.'));
  // The regex is case-insensitive for units; the prefix is not: m is milli, M mega.
  if (m[2]) value *= PREFIX[m[2]] ?? PREFIX[m[2].toLowerCase()] ?? 1;
  else if (kind === 'diode_mode' && !m[3] && Math.abs(value) > 10) value /= 1000;
  if (!Number.isFinite(value)) return null;
  if (value < 0 && (kind === 'resistance' || kind === 'continuity' || kind === 'frequency')) return null;
  return { raw, value, open: false };
}

export function formatValue(value: number | null, open: boolean, kind: MeasurementKind): string {
  if (open) return 'OL';
  if (value == null) return '—';
  const unit = KIND_UNIT[kind];
  const a = Math.abs(value);
  const n = (x: number) => String(Number(x.toPrecision(4)));
  if (kind === 'diode_mode' || (kind === 'voltage' && a >= 0.1) || a === 0) return `${n(value)} ${unit}`;
  if (a >= 1e6) return `${n(value / 1e6)} M${unit}`;
  if (a >= 1e3) return `${n(value / 1e3)} k${unit}`;
  if (a < 1) return `${n(value * 1e3)} m${unit}`;
  return `${n(value)} ${unit}`;
}

/** The technician's own judgement of a reading. The app shows the difference and never fills this in. Same words as the Service Desk. */
export const JUDGEMENT_LABEL = {
  normal: 'OK', abnormal: 'Not close', short_suspected: 'Looks shorted', short_confirmed: 'Shorted, confirmed',
  open_suspected: 'Looks open', open_confirmed: 'Open, confirmed', intermittent: 'Comes and goes', inconclusive: 'Not clear', not_tested: 'Not tested',
} as const;
export type Judgement = keyof typeof JUDGEMENT_LABEL;
/** What can be tapped here. "Confirmed" needs a written proof and is recorded at the desk. */
export const JUDGEMENTS = ['normal', 'abnormal', 'short_suspected', 'open_suspected'] as const satisfies readonly Judgement[];

export function judgementProblem(judgement: Judgement | null | undefined, reference: ReferenceValue | null, note: string | null): string | null {
  return (judgement === 'normal' || judgement === 'abnormal') && !reference && !note?.trim()
    ? 'This reading has no reference to compare with. Add a reference, or write in the note what you compared it with.' : null;
}

export interface ReferenceValue { value: number | null; open: boolean; raw: string; source: string }

export interface Measurement {
  id: string;
  at: string;
  kind: MeasurementKind;
  refdes: string | null;
  pin: string | null;
  net: string | null;
  reading: Reading;
  powerState: PowerState;
  meterMode: string;
  groundReference: string | null;
  setup: string | null;
  reference: ReferenceValue | null;
  technician: string | null;
  note: string | null;
  /** Missing or null: not judged yet. */
  judgement?: Judgement | null;
  boardFile: string | null;
  boardSha256: string | null;
  /** Place of the pin in the board file. Tells apart parts and pins with the same name. Missing in older readings. */
  spot?: { part: number; pin: number } | null;
}

export type MeasurementDraft = Omit<Measurement, 'id' | 'at' | 'reading' | 'boardFile' | 'boardSha256'> & { text: string };

/** Problems that stop a reading from being recorded. Empty = fine. */
export function measurementProblems(d: MeasurementDraft): string[] {
  const out: string[] = [];
  if (!d.net && !(d.refdes && d.pin)) out.push('Choose a pin or a net first.');
  if (!parseReading(d.text, d.kind)) out.push(d.text.trim() ? `"${d.text.trim()}" is not a ${KIND_LABEL[d.kind].toLowerCase()} reading.` : 'Enter the reading.');
  if (UNPOWERED_KINDS.has(d.kind) && d.powerState !== 'isolated_unpowered')
    out.push('This mode needs the battery and all power disconnected and the rails discharged.');
  if ((d.kind === 'voltage' || d.kind === 'current' || d.kind === 'frequency' || d.kind === 'waveform') && d.powerState === 'isolated_unpowered')
    out.push('Choose the power state the board was in.');
  if (d.kind === 'voltage' && !d.groundReference?.trim()) out.push('Enter where the black probe was (ground reference).');
  if (NEEDS_SETUP.has(d.kind) && !d.setup?.trim()) out.push('Describe the instrument and probe setup.');
  if (d.reference && !d.reference.source.trim()) out.push('A reference value needs its source.');
  const j = judgementProblem(d.judgement, d.reference, d.note);
  if (j) out.push(j);
  return out;
}

/** The plain difference with the reference, without a verdict. Null when there is nothing to compare. */
export function difference(reading: Reading, reference: ReferenceValue | null, kind: MeasurementKind): string | null {
  if (!reference || !NUMERIC.has(kind)) return null;
  const ref = `the reference ${formatValue(reference.value, reference.open, kind)}`;
  if (reading.open || reference.open) return reading.open === reference.open ? `Same as ${ref}` : `Different from ${ref}`;
  if (reading.value == null || reference.value == null) return null;
  const d = Number((reading.value - reference.value).toPrecision(4));
  return d === 0 ? `Same as ${ref}` : `${formatValue(Math.abs(d), false, kind)} ${d < 0 ? 'below' : 'above'} ${ref}`;
}

export function pointLabel(m: Pick<Measurement, 'refdes' | 'pin' | 'net'>): string {
  const at = m.refdes ? `${m.refdes}${m.pin ? `.${m.pin}` : ''}` : '';
  return [at, m.net].filter(Boolean).join(' / ') || 'not identified';
}
