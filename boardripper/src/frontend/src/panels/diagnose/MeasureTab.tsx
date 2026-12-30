/* eslint-disable i18n/no-literal-text -- English only for now, see shared.tsx */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BoardData } from '../../parsers/types';
import { componentView, pinView } from '../../sequencer/board-model';
import { caseStore, useCaseStore } from '../../sequencer/case-store';
import {
  difference, formatValue, JUDGEMENT_LABEL, JUDGEMENTS, KIND_LABEL, KIND_UNIT, parseReading, pointLabel, POWER_LABEL, UNPOWERED_KINDS,
  type Judgement, type Measurement, type MeasurementKind, type PowerState,
} from '../../sequencer/measurements';
import { isDeskReading } from '../../sequencer/desk';
import { findOnBoard, readingStore, useReadingStore, type FormState, type Spot } from '../../sequencer/reading-store';
import { Empty } from './shared';

const shown = (m: Measurement) => (m.kind === 'waveform' || m.kind === 'visual' ? m.reading.raw : formatValue(m.reading.value, m.reading.open, m.kind));

export function MeasureTab({ simple, board, fileName, partIndex, pinIndex, net }: {
  simple: boolean; board: BoardData | null; fileName: string; partIndex: number | null; pinIndex: number | null; net: string | null;
}) {
  const hasDiode = useMemo(() => !!board?.parts.some(p => p.pins.some(x => x.diode && x.diode.kind !== 'none')), [board]);
  const { current } = useCaseStore();
  const { open: reading } = useReadingStore();
  const pin = board && partIndex != null && pinIndex != null ? pinView(board, partIndex, pinIndex) : null;
  const useNet = pin ? pin.net : net;
  const spot: Spot | null = pin ? { file: fileName, partIndex, pinIndex, net: pin.net, label: `${pin.refdes}.${pin.pin}` } : useNet ? { file: fileName, partIndex: null, pinIndex: null, net: useNet, label: useNet } : null;
  const formKey = readingStore.key(spot);
  const form = readingStore.form(spot);
  const kind = form.kind ?? (hasDiode ? 'diode_mode' : 'resistance');
  // Messages belong to one form: another pin or reading starts without them.
  const [said, setSaid] = useState<{ key: string; problems: string[]; done: string }>({ key: '', problems: [], done: '' });
  const problems = said.key === formKey ? said.problems : [], done = said.key === formKey ? said.done : '';
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [more, setMore] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const readingId = reading?.id;
  useEffect(() => { if (readingId) top.current?.scrollIntoView({ block: 'nearest' }); }, [readingId]);
  const fromDesk = !!reading && isDeskReading(reading);
  const component = board && partIndex != null ? componentView(board, partIndex) : null;
  const elsewhere = !!reading && !!board && !findOnBoard(board, fileName, reading);
  const before = !reading && spot ? [...(current?.measurements ?? [])].reverse().find(m => (pin ? m.refdes === pin.refdes && m.pin === pin.pin && (!m.boardFile || m.boardFile === fileName) : !m.refdes && m.net === useNet)) : undefined;
  const stored = reading ? undefined : pin?.references.find(r => kind === 'diode_mode' ? r.kind === 'diode' : kind === 'voltage' && r.kind === 'voltage');
  const set = (p: Partial<FormState>) => { setSaid({ key: '', problems: [], done: '' }); readingStore.change(spot, p); };
  const unpowered = UNPOWERED_KINDS.has(kind);
  const typedRef = form.refText.trim() ? parseReading(form.refText, kind) : null;
  const reference = reading ? reading.reference : typedRef ? { ...typedRef, source: form.refSource } : stored && !form.refText.trim() ? { value: stored.volts, open: stored.open, raw: stored.raw, source: stored.source } : null;
  const typed = reading ? reading.reading : parseReading(form.text, kind);
  const apart = typed && difference(typed, reference, kind);
  const free = kind === 'waveform' || kind === 'visual';

  const store = async (): Promise<{ problems: string[]; done: string }> => {
    if (reading) {
      const problem = caseStore.judge(reading.id, form.judgement, form.note.trim() || null);
      return problem ? { problems: [problem], done: '' } : { problems: [], done: 'Change saved.' };
    }
    if (!form.power) return { problems: [unpowered ? 'Confirm the board is disconnected and discharged.' : 'Choose the power state.'], done: '' };
    if (form.refText.trim() && !typedRef) return { problems: [`"${form.refText.trim()}" is not a reference value.`], done: '' };
    return { done: 'Saved. Tap the next pin.', problems: await caseStore.addMeasurement({
      kind, refdes: pin?.refdes ?? null, pin: pin?.pin ?? null, net: useNet, spot: pin ? { part: pin.partIndex, pin: pin.pinIndex } : null, text: form.text, powerState: form.power,
      meterMode: form.mode.trim() || KIND_LABEL[kind], groundReference: form.ground.trim() || null, setup: form.setup.trim() || null,
      reference,
      technician: current?.technician ?? null, note: form.note.trim() || null, judgement: form.judgement,
    }) };
  };
  const save = async () => {
    // Not the state: two taps can arrive before the next drawing.
    if (saving.current) return;
    saving.current = true; setBusy(true);
    try {
      const out = await store();
      if (!out.problems.length) {
        readingStore.saved(formKey);
        if (!await caseStore.written()) out.done = ''; // the panel says why and what to do
      }
      setSaid({ key: formKey, problems: out.problems, done: out.problems.length ? '' : out.done });
      // The note and the reference are in the closed part: open it when one of them is what is missing.
      if (out.problems.some(p => /note|reference/i.test(p))) setMore(true);
    } finally { saving.current = false; setBusy(false); }
  };

  const mode = (
        <label>Mode
          <select value={kind} disabled={!!reading} data-testid="dx-kind" onChange={e => { const next = e.target.value as MeasurementKind; set({ kind: next, power: UNPOWERED_KINDS.has(next) === unpowered ? form.power : '' }); }}>
            {(Object.keys(KIND_LABEL) as MeasurementKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
  );
  const ground = <label>Ground reference{kind === 'voltage' ? '' : ' (optional)'}
    <input value={form.ground} readOnly={!!reading} data-testid="dx-ground" onChange={e => set({ ground: e.target.value })} placeholder="Where the black probe was" /></label>;

  const waiting = readingStore.waiting(formKey);
  const there = !simple || !!pin || !!useNet || !!reading;

  return (
    <>
      {waiting.length > 0 && <div className="dx-unsaved" data-testid="dx-unsaved"><span>Not saved yet:</span>{waiting.map(w => <button key={w.key} type="button" className="dx-btn" onClick={w.go}>{w.label}</button>)}</div>}
      {done && <p className="dx-done" role="status" data-testid="dx-done">{done}</p>}
      {there && <div className={`dx-point${pin || reading ? ' dx-point-on' : ''}`} data-testid="dx-point" ref={top}>
        {reading ? <span translate="no" className="dx-mono">{pointLabel(reading)}</span>
          : pin ? <span translate="no" className="dx-mono">{pin.refdes}.{pin.pin}{pin.net ? ` / ${pin.net}` : ' (not connected)'}</span>
            : useNet ? <span translate="no" className="dx-mono">{useNet}</span>
              : <span className="dx-dim">Tap the pin you are probing</span>}
        {component && (component.kind !== 'unknown' || component.value) && <small>{[component.kind === 'unknown' ? null : component.kind, component.value].filter(Boolean).join(', ')}</small>}
        {reading && <small>Saved reading: {shown(reading)}, {reading.judgement ? JUDGEMENT_LABEL[reading.judgement] : 'not judged'}</small>}
        {before && <button type="button" className="dx-link" data-testid="dx-before" onClick={() => readingStore.openReading(before)}>Measured here: {shown(before)}, {before.judgement ? JUDGEMENT_LABEL[before.judgement] : 'not judged'}</button>}
        {elsewhere && reading && <small className="dx-warn" data-testid="dx-elsewhere">{reading.boardFile && reading.boardFile !== fileName ? `Measured on ${reading.boardFile}. Open that file to see the pin.` : 'This point is not on the open board, so nothing is highlighted.'}</small>}
      </div>}
      {there && fromDesk && <p className="dx-notes">This reading was typed on the ticket. Change it there.</p>}
      {there && !fromDesk && <form className="dx-form" onSubmit={e => { e.preventDefault(); void save(); }}>
        {!simple && mode}
        {unpowered ? (
          <label className="dx-check"><input type="checkbox" data-testid="dx-safe" checked={form.power === 'isolated_unpowered'} disabled={!!reading} onChange={e => set({ power: e.target.checked ? 'isolated_unpowered' : '' })} />
            <span>Battery and all power are disconnected and the rails are discharged</span></label>
        ) : (
          <label>Power state
            <select value={form.power} disabled={!!reading} data-testid="dx-power" onChange={e => set({ power: e.target.value as PowerState | '' })}>
              <option value="">Choose</option>
              {(Object.keys(POWER_LABEL) as PowerState[]).filter(k => k !== 'isolated_unpowered' || kind === 'visual').map(k => <option key={k} value={k}>{POWER_LABEL[k]}</option>)}
            </select>
          </label>
        )}
        <label>{free ? 'What you saw' : `Reading${KIND_UNIT[kind] ? ` (${KIND_UNIT[kind]})` : ''}`}
          <input value={form.text} readOnly={!!reading} data-testid="dx-reading" onChange={e => set({ text: e.target.value })} placeholder={kind === 'diode_mode' ? '0.412, 412m or OL' : kind === 'resistance' ? '4.7k or OL' : ''} autoCorrect="off" autoCapitalize="off" spellCheck={false} />
          {reference && <small data-testid="dx-apart">{apart ?? `Reference ${formatValue(reference.value, reference.open, kind)}`}{!reading && !typedRef && ', from the board file'}</small>}
        </label>
        {kind === 'voltage' && ground}
        {(kind === 'current' || kind === 'frequency' || kind === 'waveform') && <label>Instrument and setup
          <input value={form.setup} readOnly={!!reading} onChange={e => set({ setup: e.target.value })} placeholder="Probe, range, coupling" /></label>}
        <p className="dx-ask" id="dx-ask">How is it?</p>
        <div className="dx-judge" role="radiogroup" aria-labelledby="dx-ask">
          {JUDGEMENTS.map(j => <label key={j} className={`dx-j-${j}`}>
            <input type="radio" name="dx-result" value={j} checked={form.judgement === j} data-testid={`dx-judge-${j}`} onChange={() => set({ judgement: j })} />
            <span>{JUDGEMENT_LABEL[j]}</span></label>)}
        </div>
        {problems.length > 0 && <ul className="dx-problems" role="alert" data-testid="dx-problems">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
        <button type="submit" className="dx-btn dx-btn-main dx-big" disabled={busy} data-testid="dx-save">{busy ? 'Saving' : reading ? 'Save change' : form.judgement ? `Save as ${JUDGEMENT_LABEL[form.judgement]}` : 'Save without an answer'}</button>
        {reading && <div className="dx-actions">
          <button type="button" className="dx-btn" data-testid="dx-again" onClick={() => readingStore.measureAgain()}>Measure here again</button>
          <button type="button" className="dx-btn" data-testid="dx-close" onClick={() => readingStore.close()}>Close reading</button>
        </div>}
        {reading && <p className="dx-notes">You can change the answer and the note. The measured value stays as it was; if it was typed wrong, measure again.</p>}
        <details open={more} onToggle={e => setMore(e.currentTarget.open)}>
          <summary>{simple ? `${KIND_LABEL[kind]}. Change, or add a note` : 'Note, reference and set-up'}</summary>
          {simple && mode}
          <label>Note<input value={form.note} data-testid="dx-note" onChange={e => set({ note: e.target.value })} /></label>
          {stored && !form.refText && <p className="dx-notes">Using {stored.open ? 'OL' : `${stored.volts} V`} ({stored.source}).</p>}
          {kind !== 'voltage' && kind !== 'visual' && ground}
          {!free && <label>Reference value<input value={form.refText} readOnly={!!reading} onChange={e => set({ refText: e.target.value })} placeholder="Leave empty if you have none" /></label>}
          {form.refText.trim() !== '' && <label>Where the reference comes from<input value={form.refSource} readOnly={!!reading} onChange={e => set({ refSource: e.target.value })} placeholder="Schematic page, datasheet, known-good board" /></label>}
          <label>Meter mode and polarity<input value={form.mode} readOnly={!!reading} onChange={e => set({ mode: e.target.value })} /></label>
        </details>
      </form>}
      {(!simple || !!current?.measurements.length) && <h4 className="dx-h">Readings in this case</h4>}
      {current?.measurements.length ? <ReadingList list={current.measurements} /> : !simple && <Empty>None yet. The first reading starts a case.</Empty>}
    </>
  );
}

/** Readings, newest first. A tap on a card opens it and shows its pin. Ones taken here can still be judged; the desk's own are judged at the desk. */
export function ReadingList({ list }: { list: Measurement[] }) {
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const { open } = useReadingStore();
  const change = (m: Measurement, value: string) => {
    const text = caseStore.judge(m.id, (value || null) as Judgement | null);
    if (!text) readingStore.saved(`m:${m.id}`); // the form shows what was chosen here
    setProblem(text ? { id: m.id, text } : null);
  };
  return (
    <ul className="dx-readings" data-testid="dx-readings">
      {[...list].reverse().map(m => (
        <li key={m.id} className={`dx-card dx-j-${m.judgement ?? 'none'}`} data-open={open?.id === m.id || undefined}>
          <div className="dx-read">
            <button type="button" className="dx-open dx-mono" translate="no" aria-pressed={open?.id === m.id} aria-label={`Open the reading ${shown(m)} at ${pointLabel(m)}`} data-testid="dx-open" onClick={() => readingStore.openReading(m)}>{shown(m)}</button>
            {isDeskReading(m) ? (m.judgement ? <span className={`dx-verdict dx-j-${m.judgement}`}>{JUDGEMENT_LABEL[m.judgement]}</span> : null)
              : <select className={`dx-verdict dx-j-${m.judgement ?? 'none'}`} value={m.judgement ?? ''} aria-label={`Judgement of ${pointLabel(m)}`} onChange={e => change(m, e.target.value)}>
                  <option value="">Not judged</option>
                  {JUDGEMENTS.map(j => <option key={j} value={j}>{JUDGEMENT_LABEL[j]}</option>)}
                  {m.judgement && !(JUDGEMENTS as readonly string[]).includes(m.judgement) && <option value={m.judgement}>{JUDGEMENT_LABEL[m.judgement]}</option>}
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
