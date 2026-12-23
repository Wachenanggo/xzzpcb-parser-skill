/* eslint-disable i18n/no-literal-text -- English only for now, see shared.tsx */
import { useState } from 'react';
import type { BoardData } from '../../parsers/types';
import { pinView } from '../../sequencer/board-model';
import { caseStore, useCaseStore } from '../../sequencer/case-store';
import {
  formatValue, KIND_LABEL, KIND_UNIT, parseReading, pointLabel, POWER_LABEL, UNPOWERED_KINDS,
  type Measurement, type MeasurementKind, type PowerState,
} from '../../sequencer/measurements';
import { Empty } from './shared';

export interface FormState { kind: MeasurementKind; power: PowerState | ''; text: string; ground: string; setup: string; mode: string; refText: string; refSource: string; note: string }
export const EMPTY_FORM: FormState = { kind: 'resistance', power: '', text: '', ground: '', setup: '', mode: '', refText: '', refSource: '', note: '' };

export function MeasureTab({ board, partIndex, pinIndex, net, form, setForm }: {
  board: BoardData | null; partIndex: number | null; pinIndex: number | null; net: string | null;
  form: FormState; setForm: (f: FormState) => void;
}) {
  const { current } = useCaseStore();
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const pin = board && partIndex != null && pinIndex != null ? pinView(board, partIndex, pinIndex) : null;
  const useNet = pin ? pin.net : net;
  const stored = pin?.references.find(r => form.kind === 'diode_mode' ? r.kind === 'diode' : form.kind === 'voltage' && r.kind === 'voltage');
  const set = (p: Partial<FormState>) => { setProblems([]); setForm({ ...form, ...p }); };
  const unpowered = UNPOWERED_KINDS.has(form.kind);
  const free = form.kind === 'waveform' || form.kind === 'visual';

  const save = async () => {
    if (!form.power) { setProblems([unpowered ? 'Confirm the board is disconnected and discharged.' : 'Choose the power state.']); return; }
    const typedRef = form.refText.trim() ? parseReading(form.refText, form.kind) : null;
    if (form.refText.trim() && !typedRef) { setProblems([`"${form.refText.trim()}" is not a reference value.`]); return; }
    setBusy(true);
    try {
      const out = await caseStore.addMeasurement({
        kind: form.kind, refdes: pin?.refdes ?? null, pin: pin?.pin ?? null, net: useNet, text: form.text, powerState: form.power,
        meterMode: form.mode.trim() || KIND_LABEL[form.kind], groundReference: form.ground.trim() || null, setup: form.setup.trim() || null,
        reference: typedRef ? { ...typedRef, source: form.refSource } : stored ? { value: stored.volts, open: stored.open, raw: stored.raw, source: stored.source } : null,
        technician: current?.technician ?? null, note: form.note.trim() || null,
      });
      setProblems(out);
      if (!out.length) setForm({ ...form, text: '', refText: '', note: '' });
    } finally { setBusy(false); }
  };

  return (
    <>
      <div className="dx-point" data-testid="dx-point">
        {pin ? <span translate="no" className="dx-mono">{pin.refdes}.{pin.pin}{pin.net ? ` / ${pin.net}` : ' (not connected)'}</span>
          : useNet ? <span translate="no" className="dx-mono">{useNet}</span>
            : <span className="dx-dim">Tap the pin you are probing</span>}
      </div>
      <form className="dx-form" onSubmit={e => { e.preventDefault(); void save(); }}>
        <label>Mode
          <select value={form.kind} data-testid="dx-kind" onChange={e => { const kind = e.target.value as MeasurementKind; set({ kind, power: UNPOWERED_KINDS.has(kind) === unpowered ? form.power : '' }); }}>
            {(Object.keys(KIND_LABEL) as MeasurementKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
        {unpowered ? (
          <label className="dx-check"><input type="checkbox" data-testid="dx-safe" checked={form.power === 'isolated_unpowered'} onChange={e => set({ power: e.target.checked ? 'isolated_unpowered' : '' })} />
            <span>Battery and all power are disconnected and the rails are discharged</span></label>
        ) : (
          <label>Power state
            <select value={form.power} data-testid="dx-power" onChange={e => set({ power: e.target.value as PowerState | '' })}>
              <option value="">Choose</option>
              {(Object.keys(POWER_LABEL) as PowerState[]).filter(k => k !== 'isolated_unpowered' || form.kind === 'visual').map(k => <option key={k} value={k}>{POWER_LABEL[k]}</option>)}
            </select>
          </label>
        )}
        <label>{free ? 'What you saw' : `Reading${KIND_UNIT[form.kind] ? ` (${KIND_UNIT[form.kind]})` : ''}`}
          <input value={form.text} data-testid="dx-reading" onChange={e => set({ text: e.target.value })} placeholder={form.kind === 'diode_mode' ? '0.412, 412m or OL' : form.kind === 'resistance' ? '4.7k or OL' : ''} autoCorrect="off" autoCapitalize="off" spellCheck={false} />
        </label>
        {form.kind !== 'visual' && <label>Ground reference{form.kind === 'voltage' ? '' : ' (optional)'}
          <input value={form.ground} data-testid="dx-ground" onChange={e => set({ ground: e.target.value })} placeholder="Where the black probe was" /></label>}
        {(form.kind === 'current' || form.kind === 'frequency' || form.kind === 'waveform') && <label>Instrument and setup
          <input value={form.setup} onChange={e => set({ setup: e.target.value })} placeholder="Probe, range, coupling" /></label>}
        <details>
          <summary>Reference, meter mode and notes</summary>
          {stored && !form.refText && <p className="dx-notes">Using {stored.open ? 'OL' : `${stored.volts} V`} ({stored.source}).</p>}
          {!free && <label>Reference value<input value={form.refText} onChange={e => set({ refText: e.target.value })} placeholder="Leave empty if you have none" /></label>}
          {form.refText.trim() !== '' && <label>Where the reference comes from<input value={form.refSource} onChange={e => set({ refSource: e.target.value })} placeholder="Schematic page, datasheet, known-good board" /></label>}
          <label>Meter mode and polarity<input value={form.mode} onChange={e => set({ mode: e.target.value })} /></label>
          <label>Note<input value={form.note} onChange={e => set({ note: e.target.value })} /></label>
        </details>
        {problems.length > 0 && <ul className="dx-problems" role="alert" data-testid="dx-problems">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
        <button type="submit" className="dx-btn dx-btn-main" disabled={busy} data-testid="dx-save">Record reading</button>
      </form>
      <h4 className="dx-h">Readings in this case</h4>
      {current?.measurements.length ? <ReadingList list={current.measurements} /> : <Empty>None yet. The first reading starts a case.</Empty>}
    </>
  );
}

export function ReadingList({ list }: { list: Measurement[] }) {
  return (
    <ul className="dx-readings" data-testid="dx-readings">
      {[...list].reverse().map(m => (
        <li key={m.id}>
          <b className="dx-mono" translate="no">{m.kind === 'waveform' || m.kind === 'visual' ? m.reading.raw : formatValue(m.reading.value, m.reading.open, m.kind)}</b>
          <span className="dx-mono" translate="no">{pointLabel(m)}</span>
          <small>{KIND_LABEL[m.kind]} · {POWER_LABEL[m.powerState]}{m.note ? ` · ${m.note}` : ''}</small>
        </li>
      ))}
    </ul>
  );
}
