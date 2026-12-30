/* eslint-disable i18n/no-literal-text -- English only for now, see shared.tsx */
import { useMemo, useState } from 'react';
import type { BoardData } from '../../parsers/types';
import { pinView } from '../../sequencer/board-model';
import { caseStore, useCaseStore } from '../../sequencer/case-store';
import {
  difference, formatValue, JUDGEMENT_LABEL, JUDGEMENTS, KIND_LABEL, KIND_UNIT, parseReading, pointLabel, POWER_LABEL, UNPOWERED_KINDS,
  type Judgement, type Measurement, type MeasurementKind, type PowerState,
} from '../../sequencer/measurements';
import { isDeskReading } from '../../sequencer/desk';
import { Empty } from './shared';

/** kind null: not chosen yet, so diode mode when the board file has diode readings. */
export interface FormState { kind: MeasurementKind | null; power: PowerState | ''; text: string; ground: string; setup: string; mode: string; refText: string; refSource: string; note: string }
export const EMPTY_FORM: FormState = { kind: null, power: '', text: '', ground: '', setup: '', mode: '', refText: '', refSource: '', note: '' };

export function MeasureTab({ simple, board, partIndex, pinIndex, net, form, setForm }: {
  simple: boolean; board: BoardData | null; partIndex: number | null; pinIndex: number | null; net: string | null;
  form: FormState; setForm: (f: FormState) => void;
}) {
  const hasDiode = useMemo(() => !!board?.parts.some(p => p.pins.some(x => x.diode && x.diode.kind !== 'none')), [board]);
  const kind = form.kind ?? (hasDiode ? 'diode_mode' : 'resistance');
  const { current } = useCaseStore();
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [more, setMore] = useState(false);
  const pin = board && partIndex != null && pinIndex != null ? pinView(board, partIndex, pinIndex) : null;
  const useNet = pin ? pin.net : net;
  const stored = pin?.references.find(r => kind === 'diode_mode' ? r.kind === 'diode' : kind === 'voltage' && r.kind === 'voltage');
  const set = (p: Partial<FormState>) => { setProblems([]); setDone(false); setForm({ ...form, ...p }); };
  const unpowered = UNPOWERED_KINDS.has(kind);
  const typedRef = form.refText.trim() ? parseReading(form.refText, kind) : null;
  const reference = typedRef ? { ...typedRef, source: form.refSource } : stored && !form.refText.trim() ? { value: stored.volts, open: stored.open, raw: stored.raw, source: stored.source } : null;
  const typed = parseReading(form.text, kind);
  const apart = typed && difference(typed, reference, kind);
  const free = kind === 'waveform' || kind === 'visual';

  const save = async (judgement: Judgement | null) => {
    if (!form.power) { setProblems([unpowered ? 'Confirm the board is disconnected and discharged.' : 'Choose the power state.']); return; }
    if (form.refText.trim() && !typedRef) { setProblems([`"${form.refText.trim()}" is not a reference value.`]); return; }
    setBusy(true);
    try {
      const out = await caseStore.addMeasurement({
        kind, refdes: pin?.refdes ?? null, pin: pin?.pin ?? null, net: useNet, text: form.text, powerState: form.power,
        meterMode: form.mode.trim() || KIND_LABEL[kind], groundReference: form.ground.trim() || null, setup: form.setup.trim() || null,
        reference,
        technician: current?.technician ?? null, note: form.note.trim() || null, judgement,
      });
      setProblems(out);
      // The note and the reference are in the closed part: open it when one of them is what is missing.
      if (out.some(p => /note|reference/i.test(p))) setMore(true);
      if (!out.length) setForm({ ...form, text: '', refText: '', note: '' });
      setDone(!out.length);
    } finally { setBusy(false); }
  };

  const mode = (
        <label>Mode
          <select value={kind} data-testid="dx-kind" onChange={e => { const next = e.target.value as MeasurementKind; set({ kind: next, power: UNPOWERED_KINDS.has(next) === unpowered ? form.power : '' }); }}>
            {(Object.keys(KIND_LABEL) as MeasurementKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
  );
  const ground = <label>Ground reference{kind === 'voltage' ? '' : ' (optional)'}
    <input value={form.ground} data-testid="dx-ground" onChange={e => set({ ground: e.target.value })} placeholder="Where the black probe was" /></label>;

  return (
    <>
      {done && <p className="dx-done" role="status" data-testid="dx-done">Saved. Tap the next pin.</p>}
      {(!simple || !!pin || !!useNet) && <div className="dx-point" data-testid="dx-point">
        {pin ? <span translate="no" className="dx-mono">{pin.refdes}.{pin.pin}{pin.net ? ` / ${pin.net}` : ' (not connected)'}</span>
          : useNet ? <span translate="no" className="dx-mono">{useNet}</span>
            : <span className="dx-dim">Tap the pin you are probing</span>}
      </div>}
      {(!simple || !!pin || !!useNet) && <form className="dx-form" onSubmit={e => { e.preventDefault(); void save(null); }}>
        {!simple && mode}
        {unpowered ? (
          <label className="dx-check"><input type="checkbox" data-testid="dx-safe" checked={form.power === 'isolated_unpowered'} onChange={e => set({ power: e.target.checked ? 'isolated_unpowered' : '' })} />
            <span>Battery and all power are disconnected and the rails are discharged</span></label>
        ) : (
          <label>Power state
            <select value={form.power} data-testid="dx-power" onChange={e => set({ power: e.target.value as PowerState | '' })}>
              <option value="">Choose</option>
              {(Object.keys(POWER_LABEL) as PowerState[]).filter(k => k !== 'isolated_unpowered' || kind === 'visual').map(k => <option key={k} value={k}>{POWER_LABEL[k]}</option>)}
            </select>
          </label>
        )}
        <label>{free ? 'What you saw' : `Reading${KIND_UNIT[kind] ? ` (${KIND_UNIT[kind]})` : ''}`}
          <input value={form.text} data-testid="dx-reading" onChange={e => set({ text: e.target.value })} placeholder={kind === 'diode_mode' ? '0.412, 412m or OL' : kind === 'resistance' ? '4.7k or OL' : ''} autoCorrect="off" autoCapitalize="off" spellCheck={false} />
          {reference && <small data-testid="dx-apart">{apart ?? `Reference ${formatValue(reference.value, reference.open, kind)}`}{!typedRef && ', from the board file'}</small>}
        </label>
        {kind === 'voltage' && ground}
        {(kind === 'current' || kind === 'frequency' || kind === 'waveform') && <label>Instrument and setup
          <input value={form.setup} onChange={e => set({ setup: e.target.value })} placeholder="Probe, range, coupling" /></label>}
        {problems.length > 0 && <ul className="dx-problems" role="alert" data-testid="dx-problems">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
        <p className="dx-ask" id="dx-ask">How is it? Tap one to save.</p>
        <div className="dx-judge" role="group" aria-labelledby="dx-ask">
          {JUDGEMENTS.map(j => <button key={j} type="button" className={`dx-j-${j}`} disabled={busy} data-testid={`dx-judge-${j}`} onClick={() => void save(j)}>{JUDGEMENT_LABEL[j]}</button>)}
        </div>
        <button type="submit" className="dx-link" disabled={busy} data-testid="dx-save">Save, I am not sure yet</button>
        <details open={more} onToggle={e => setMore(e.currentTarget.open)}>
          <summary>{simple ? `${KIND_LABEL[kind]}. Change, or add a note` : 'Note, reference and set-up'}</summary>
          {simple && mode}
          <label>Note<input value={form.note} data-testid="dx-note" onChange={e => set({ note: e.target.value })} /></label>
          {stored && !form.refText && <p className="dx-notes">Using {stored.open ? 'OL' : `${stored.volts} V`} ({stored.source}).</p>}
          {kind !== 'voltage' && kind !== 'visual' && ground}
          {!free && <label>Reference value<input value={form.refText} onChange={e => set({ refText: e.target.value })} placeholder="Leave empty if you have none" /></label>}
          {form.refText.trim() !== '' && <label>Where the reference comes from<input value={form.refSource} onChange={e => set({ refSource: e.target.value })} placeholder="Schematic page, datasheet, known-good board" /></label>}
          <label>Meter mode and polarity<input value={form.mode} onChange={e => set({ mode: e.target.value })} /></label>
        </details>
      </form>}
      {(!simple || !!current?.measurements.length) && <h4 className="dx-h">Readings in this case</h4>}
      {current?.measurements.length ? <ReadingList list={current.measurements} /> : !simple && <Empty>None yet. The first reading starts a case.</Empty>}
    </>
  );
}

/** Readings, newest first. Ones taken here can still be judged; the desk's own are judged at the desk. */
export function ReadingList({ list }: { list: Measurement[] }) {
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const change = (m: Measurement, value: string) => {
    const text = caseStore.judge(m.id, (value || null) as Judgement | null);
    setProblem(text ? { id: m.id, text } : null);
  };
  return (
    <ul className="dx-readings" data-testid="dx-readings">
      {[...list].reverse().map(m => (
        <li key={m.id}>
          <div className="dx-read">
            <b className="dx-mono" translate="no">{m.kind === 'waveform' || m.kind === 'visual' ? m.reading.raw : formatValue(m.reading.value, m.reading.open, m.kind)}</b>
            {isDeskReading(m) ? (m.judgement ? <span className={`dx-verdict dx-j-${m.judgement}`}>{JUDGEMENT_LABEL[m.judgement]}</span> : null)
              : <select className={`dx-verdict dx-j-${m.judgement ?? 'none'}`} value={m.judgement ?? ''} aria-label={`Judgement of ${pointLabel(m)}`} onChange={e => change(m, e.target.value)}>
                  <option value="">Not judged</option>
                  {JUDGEMENTS.map(j => <option key={j} value={j}>{JUDGEMENT_LABEL[j]}</option>)}
                </select>}
          </div>
          <span className="dx-mono" translate="no">{pointLabel(m)}</span>
          <small>{[KIND_LABEL[m.kind], difference(m.reading, m.reference, m.kind), POWER_LABEL[m.powerState], m.note].filter(Boolean).join(' · ')}</small>
          {problem?.id === m.id && <p className="dx-problems" role="alert">{problem.text}</p>}
        </li>
      ))}
    </ul>
  );
}
