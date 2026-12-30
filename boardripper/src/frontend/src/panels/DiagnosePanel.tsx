/* eslint-disable i18n/no-literal-text -- English only for now, see diagnose/shared.tsx */
/**
 * Diagnostic workspace: Circuit Sequencer's rules on the board that is open.
 * The canvas, selection and net highlight stay the app's own; this panel only
 * reads them and calls the same navigation the other panels use.
 */
import { useState } from 'react';
import { useBoardStore } from '../hooks/useBoardStore';
import { boardStore } from '../store/board-store';
import type { Part } from '../parsers/types';
import { fileInputRefs } from '../store/file-inputs';
import { isNoConnect } from '../sequencer/board-model';
import { caseStore, useCaseStore } from '../sequencer/case-store';
import { EMPTY_FORM, readingStore, useReadingStore } from '../sequencer/reading-store';
import { InspectTab } from './diagnose/InspectTab';
import { TraceTab } from './diagnose/TraceTab';
import { MeasureTab } from './diagnose/MeasureTab';
import { AssistTab } from './diagnose/AssistTab';
import { ChargingTab } from './diagnose/ChargingTab';
import { CasesTab } from './diagnose/CasesTab';
import { Empty, FindBox } from './diagnose/shared';

const TABS = [['measure', 'Measure'], ['inspect', 'Part info'], ['assist', 'Next test']] as const;
const MORE = [['trace', 'Trace'], ['charging', 'Charging'], ['cases', 'Cases']] as const;
type TabId = typeof TABS[number][0] | typeof MORE[number][0];

/** Always in sight when the board was opened from a ticket: is my work on the ticket or not? */
function TicketBar() {
  const { link, linked, simple, syncState, syncMessage } = useCaseStore();
  if (!link || (!linked && !simple)) return null;
  return (
    <div className={`dx-ticket dx-bar dx-bar-${syncState}`} role="status" data-testid="dx-bar">
      <b translate="no">{link.ticket}</b>
      <span>{!linked ? 'Not connected to the Service Desk' : simple && syncState === 'idle' && syncMessage.startsWith('Linked') ? 'Readings go to the ticket by themselves' : syncMessage || 'Readings go to the ticket by themselves'}</span>
      {syncState === 'error' && <button type="button" className="dx-btn dx-btn-main" data-testid="dx-sync" onClick={() => void caseStore.sync()}>Try again</button>}
      {linked && <a className="dx-btn" data-testid="dx-back" href={`${link.desk}/#/t/${encodeURIComponent(link.ticket)}/diagnosis`}>Back to ticket</a>}
    </div>
  );
}

/** A finger lands on the part more often than on one small pin, so the part's pins are offered as buttons. */
function PinPicker({ part, onPick }: { part: Part; onPick: (index: number) => void }) {
  const pins = part.pins.map((p, i) => ({ p, i })).filter(x => !isNoConnect(x.p.net));
  const shown = pins.slice(0, 12);
  return (
    <div data-testid="dx-pins">
      <h3 className="dx-title"><span translate="no">{part.name}</span>: which pin?</h3>
      {!pins.length && <p className="dx-notes">No connected pin is stored for this part. Tap another part.</p>}
      <div className="dx-pins">{shown.map(({ p, i }) => <button key={i} type="button" className="dx-btn" onClick={() => onPick(i)}><b translate="no">{p.number || p.name || i + 1}</b> <span translate="no">{p.net}</span></button>)}</div>
      {pins.length > shown.length && <p className="dx-notes">{pins.length - shown.length} more. Zoom in on the board and tap the pin.</p>}
    </div>
  );
}

export function DiagnosePanel() {
  const { board, fileName, selection } = useBoardStore();
  const { link, simple, deskToConfirm, error, targetNote } = useCaseStore();
  const [picked, setTab] = useState<TabId>(link ? 'measure' : 'inspect');
  const tab = simple ? 'measure' : picked;
  const [open, setOpen] = useState(false);
  const more = open || MORE.some(([id]) => id === tab);
  const { open: reading } = useReadingStore();
  const pin = board && selection.partIndex != null && selection.pinIndex != null ? board.parts[selection.partIndex]?.pins[selection.pinIndex] : null;
  const part = board && selection.partIndex != null ? board.parts[selection.partIndex] : null;
  const raw = pin ? pin.net : selection.highlightedNet;
  const net = isNoConnect(raw) ? null : raw;
  const { partIndex, pinIndex } = selection;
  const key = `${fileName}|${partIndex}|${net}`;
  return (
    <div className="dx-panel" data-testid="diagnose-panel">
      {!simple && <div className="dx-tabs" role="tablist" aria-label="Diagnostic workspace">
        {[...TABS, ...(more ? MORE : [])].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} data-testid={`dx-tab-${id}`} onClick={() => { setTab(id); setOpen(false); }}>{label}</button>)}
        {!more && <button type="button" aria-expanded={false} data-testid="dx-more" onClick={() => setOpen(true)}>More</button>}
      </div>}
      {!deskToConfirm && <TicketBar />}
      {deskToConfirm && (
        <div className="dx-confirm" role="alert" data-testid="dx-desk-confirm">
          <p>This link connects ticket <b translate="no">{link?.ticket}</b> to the Service Desk at <b translate="no">{deskToConfirm}</b>. Readings and notes you record for this ticket are sent there by themselves. Board files are not.</p>
          <button type="button" className="dx-btn dx-btn-main" onClick={() => caseStore.acceptDesk()}>This is our Service Desk</button>
          <button type="button" className="dx-link" onClick={() => caseStore.rejectDesk()}>Do not connect</button>
        </div>
      )}
      {targetNote && <p className="dx-notes" role="status" data-testid="dx-target">{targetNote}</p>}
      {error && <p className="dx-problems" role="alert">{error}</p>}
      {simple && deskToConfirm ? null : <div className="dx-body" role="tabpanel">
        {simple && !board && <div className="dx-step" data-testid="dx-start">
          <h3>Choose the board file</h3>
          <button type="button" className="dx-btn dx-btn-main dx-big" onClick={() => fileInputRefs.board?.click()}>Choose file</button>
          <p className="dx-notes">It stays on this device.</p>
        </div>}
        {simple && reading ? null : simple && part && !pin ? <PinPicker part={part} onPick={i => boardStore.selectPin(partIndex!, i)} />
          : simple && board && !pin && !net ? <h3 className="dx-title" data-testid="dx-tap">Tap the pin you are measuring</h3> : null}
        {board && tab !== 'cases' && tab !== 'charging' && <FindBox board={board} />}
        {tab === 'cases' ? <CasesTab board={board} fileName={fileName} />
          : simple && !board ? null : tab === 'measure' ? <MeasureTab simple={simple} board={board} partIndex={partIndex} pinIndex={pinIndex} net={net} fileName={fileName} />
            : !board ? <Empty>Open a board file to start.</Empty>
              : tab === 'inspect' ? <InspectTab key={key} board={board} partIndex={partIndex} pinIndex={pinIndex} net={net} />
                : tab === 'trace' ? <TraceTab board={board} net={net} />
                  : tab === 'charging' ? <ChargingTab board={board} fileName={fileName} />
                    : <AssistTab board={board} fileName={fileName} net={net} onMeasure={t => {
                        boardStore.promotePartOnNet(t.probe.partIndex, t.probe.pinIndex);
                        // Unpowered safety is never ticked for the technician.
                        readingStore.prefill({ ...EMPTY_FORM, kind: t.kind, mode: t.meterMode, power: t.powerState === 'isolated_unpowered' ? '' : t.powerState, ground: t.ground ? `${t.ground.refdes}.${t.ground.pin} (${t.ground.net})` : '' });
                        setTab('measure');
                      }} />}
        {link && <button type="button" className="dx-link dx-tools" data-testid="dx-full" onClick={() => caseStore.setFull(simple)}>{simple ? 'Show all tools' : 'Show only what I need'}</button>}
      </div>}
    </div>
  );
}
