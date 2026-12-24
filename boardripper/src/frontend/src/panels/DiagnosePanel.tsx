/* eslint-disable i18n/no-literal-text -- English only for now, see diagnose/shared.tsx */
/**
 * Diagnostic workspace: Circuit Sequencer's rules on the board that is open.
 * The canvas, selection and net highlight stay the app's own; this panel only
 * reads them and calls the same navigation the other panels use.
 */
import { useState } from 'react';
import { useBoardStore } from '../hooks/useBoardStore';
import { boardStore } from '../store/board-store';
import { isNoConnect } from '../sequencer/board-model';
import { caseStore, useCaseStore } from '../sequencer/case-store';
import { InspectTab } from './diagnose/InspectTab';
import { TraceTab } from './diagnose/TraceTab';
import { EMPTY_FORM, MeasureTab } from './diagnose/MeasureTab';
import { AssistTab } from './diagnose/AssistTab';
import { ChargingTab } from './diagnose/ChargingTab';
import { CasesTab } from './diagnose/CasesTab';
import { Empty, FindBox } from './diagnose/shared';

const TABS = [['inspect', 'Inspect'], ['trace', 'Trace'], ['measure', 'Measure'], ['assist', 'Next test'], ['charging', 'Charging'], ['cases', 'Cases']] as const;
type TabId = typeof TABS[number][0];

export function DiagnosePanel() {
  const { board, fileName, selection } = useBoardStore();
  const { link, deskToConfirm, error, targetNote } = useCaseStore();
  const [tab, setTab] = useState<TabId>(link ? 'cases' : 'inspect');
  const [form, setForm] = useState(EMPTY_FORM);
  const pin = board && selection.partIndex != null && selection.pinIndex != null ? board.parts[selection.partIndex]?.pins[selection.pinIndex] : null;
  const raw = pin ? pin.net : selection.highlightedNet;
  const net = isNoConnect(raw) ? null : raw;
  const { partIndex, pinIndex } = selection;
  const key = `${fileName}|${partIndex}|${net}`;
  return (
    <div className="dx-panel" data-testid="diagnose-panel">
      <div className="dx-tabs" role="tablist" aria-label="Diagnostic workspace">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} data-testid={`dx-tab-${id}`} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {deskToConfirm && (
        <div className="dx-confirm" role="alert" data-testid="dx-desk-confirm">
          <p>This link connects ticket <b translate="no">{link?.ticket}</b> to the Service Desk at <b translate="no">{deskToConfirm}</b>. Readings and notes you save to the ticket go there. Board files do not.</p>
          <button type="button" className="dx-btn dx-btn-main" onClick={() => caseStore.acceptDesk()}>This is our Service Desk</button>
          <button type="button" className="dx-btn" onClick={() => caseStore.rejectDesk()}>Do not connect</button>
        </div>
      )}
      {targetNote && <p className="dx-notes" role="status" data-testid="dx-target">{targetNote}</p>}
      {error && <p className="dx-problems" role="alert">{error}</p>}
      <div className="dx-body" role="tabpanel">
        {board && tab !== 'cases' && tab !== 'charging' && <FindBox board={board} />}
        {tab === 'cases' ? <CasesTab board={board} fileName={fileName} />
          : tab === 'measure' ? <MeasureTab board={board} partIndex={partIndex} pinIndex={pinIndex} net={net} form={form} setForm={setForm} />
            : !board ? <Empty>Open a board file to start.</Empty>
              : tab === 'inspect' ? <InspectTab key={key} board={board} partIndex={partIndex} pinIndex={pinIndex} net={net} />
                : tab === 'trace' ? <TraceTab board={board} net={net} />
                  : tab === 'charging' ? <ChargingTab board={board} fileName={fileName} />
                    : <AssistTab board={board} fileName={fileName} net={net} onMeasure={t => {
                        boardStore.promotePartOnNet(t.probe.partIndex, t.probe.pinIndex);
                        // Unpowered safety is never ticked for the technician.
                        setForm({ ...EMPTY_FORM, kind: t.kind, mode: t.meterMode, power: t.powerState === 'isolated_unpowered' ? '' : t.powerState, ground: t.ground ? `${t.ground.refdes}.${t.ground.pin} (${t.ground.net})` : '' });
                        setTab('measure');
                      }} />}
      </div>
    </div>
  );
}
