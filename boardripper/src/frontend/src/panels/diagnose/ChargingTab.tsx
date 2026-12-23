/* eslint-disable i18n/no-literal-text -- English only for now, see shared.tsx */
import { useMemo, useState } from 'react';
import type { BoardData } from '../../parsers/types';
import { boardStore } from '../../store/board-store';
import { chargingSequence, CHARGER_PROFILES, findCharger, VALUE_SOURCE } from '../../sequencer/charging';
import { useCaseStore } from '../../sequencer/case-store';
import { formatValue } from '../../sequencer/measurements';
import { Empty } from './shared';

export function ChargingTab({ board, fileName }: { board: BoardData; fileName: string }) {
  const charger = useMemo(() => findCharger(board), [board]);
  const [volts, setVolts] = useState('19.5');
  const v = Number(volts);
  const ok = v >= 5 && v <= 28;
  const seq = useMemo(() => charger && ok ? chargingSequence(board, fileName, v) : null, [board, fileName, charger, v, ok]);
  const { current } = useCaseStore();
  if (!charger) return (
    <Empty>No charger with a checked pin map was found by part number. Known: {CHARGER_PROFILES.join(', ')}. For any other charger, trace the input, sense and battery nets under Trace and use its datasheet.</Empty>
  );
  const measured = (at: string) => {
    const dot = at.lastIndexOf('.');
    const m = current?.measurements.filter(x => x.kind === 'voltage' && x.refdes === at.slice(0, dot) && x.pin === at.slice(dot + 1)).at(-1);
    return m ? formatValue(m.reading.value, m.reading.open, m.kind) : null;
  };
  return (
    <div data-testid="dx-charging">
      <label className="dx-inline">Adapter rating (V)<input className="dx-input" inputMode="decimal" value={volts} onChange={e => setVolts(e.target.value)} /></label>
      {!ok && <Empty>Enter the adapter voltage, 5 to 28 V.</Empty>}
      {seq && 'error' in seq && <Empty>{seq.error}</Empty>}
      {seq && 'result' in seq && <>
        <h3 className="dx-title"><span translate="no">{seq.result.charger.ref} {seq.result.charger.profile}</span></h3>
        <h4 className="dx-h">Working sequence</h4>
        <ol className="dx-seq">{seq.result.steps.map(s => <li key={s.n}><b>{s.title}</b><span>{s.detail}</span><small>{s.expect}</small></li>)}</ol>
        <p className="dx-notes">The order follows the charger datasheet flow. It has not been timed on this board.</p>
        <h4 className="dx-h">What to measure</h4>
        <ul className="dx-checks">
          {seq.result.checks.map(c => {
            const got = measured(c.at);
            return (
              <li key={`${c.point}${c.at}`}>
                <b translate="no">{c.point}</b>
                <span>Probe <button type="button" className="dx-link dx-mono" translate="no" onClick={() => boardStore.focusPart(c.at.slice(0, c.at.lastIndexOf('.')))}>{c.at}</button></span>
                <span>Working value {c.expect}<small>{VALUE_SOURCE[c.src]}</small></span>
                <span>Measured {got ?? 'not yet'}</span>
                <small>If wrong, check: {c.suspect}</small>
              </li>
            );
          })}
        </ul>
      </>}
    </div>
  );
}
