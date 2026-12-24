/* eslint-disable i18n/no-literal-text -- English only for now, see shared.tsx */
import { useMemo, useState } from 'react';
import type { BoardData } from '../../parsers/types';
import { caseStore, useCaseStore } from '../../sequencer/case-store';
import { sameBoard } from '../../sequencer/repair-case';
import { investigate, type NextTest } from '../../sequencer/diagnose';
import { KIND_LABEL, POWER_LABEL } from '../../sequencer/measurements';
import { ClaimList, Empty, PinButton } from './shared';

export function AssistTab({ board, fileName, net, onMeasure }: { board: BoardData; fileName: string; net: string | null; onMeasure: (t: NextTest) => void }) {
  const { current } = useCaseStore();
  // Readings taken on another board never feed this one.
  const other = !!current?.board && !sameBoard(current.board, { fileName, format: board.format, sha256: null });
  const inv = useMemo(() => net ? investigate(board, net, other ? [] : current?.measurements ?? []) : null, [board, net, current, other]);
  const [noted, setNoted] = useState('');
  if (!inv) return <Empty>Select the rail or signal you are chasing.</Empty>;
  const n = inv.next;
  return (
    <div data-testid="dx-assist">
      <h3 className="dx-title" translate="no">{inv.net}</h3>
      {other && <p className="dx-problems">The open case is for {current!.board!.fileName}, so its readings are not used here.</p>}
      {n && (
        <section className="dx-next" data-testid="dx-next">
          <h4 className="dx-h">Next test</h4>
          <p>{n.purpose}</p>
          <dl className="dx-dl">
            <dt>Probe</dt><dd><PinButton partIndex={n.probe.partIndex} pinIndex={n.probe.pinIndex}>{n.probe.refdes}.{n.probe.pin}</PinButton> on <span className="dx-mono" translate="no">{n.probe.net}</span> ({n.probe.why})</dd>
            <dt>Ground</dt><dd>{n.ground ? <><PinButton partIndex={n.ground.partIndex} pinIndex={n.ground.pinIndex}>{n.ground.refdes}.{n.ground.pin}</PinButton> ({n.ground.why})</> : 'not identified: find a confirmed ground first'}</dd>
            <dt>Mode</dt><dd>{n.meterMode.startsWith(KIND_LABEL[n.kind]) ? n.meterMode : `${KIND_LABEL[n.kind]}: ${n.meterMode}`}</dd>
            <dt>Power</dt><dd>{POWER_LABEL[n.powerState]}</dd>
            <dt>Expected</dt><dd>{n.reference ? `${n.reference.raw} (${n.reference.source})` : 'no reference in this file'}</dd>
          </dl>
          <ul className="dx-notes">{n.interpretation.map(x => <li key={x}>{x}</li>)}</ul>
          <ul className="dx-safety">{n.safety.map(x => <li key={x}>{x}</li>)}</ul>
          <button type="button" className="dx-btn dx-btn-main" data-testid="dx-take" onClick={() => onMeasure(n)}>Go to the point and record</button>
          <button type="button" className="dx-btn" data-testid="dx-note-test" disabled={noted === n.purpose} onClick={() => {
            caseStore.addClaim({
              statement: `Next test: ${n.purpose} Probe ${n.probe.refdes}.${n.probe.pin} (${n.probe.net}), ${KIND_LABEL[n.kind].toLowerCase()}, ${POWER_LABEL[n.powerState].toLowerCase()}. Expected: ${n.reference ? `${n.reference.raw} (${n.reference.source})` : 'no reference in this file'}.`,
              evidence: 'HYPOTHESIS', basis: n.basis, author: 'app',
            });
            setNoted(n.purpose);
          }}>{noted === n.purpose ? 'Added to the case' : 'Add to the case'}</button>
        </section>
      )}
      <ClaimList title="Hypotheses, not verdicts" claims={inv.hypotheses} />
      <ClaimList title="Findings" claims={inv.findings} />
      <ClaimList title="Facts" claims={inv.facts} />
      <ClaimList title="Not known" claims={inv.unknowns} />
    </div>
  );
}
