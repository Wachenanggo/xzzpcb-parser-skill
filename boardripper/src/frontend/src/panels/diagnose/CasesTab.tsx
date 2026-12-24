/* eslint-disable i18n/no-literal-text -- English only for now, see shared.tsx */
import { Fragment, useRef, useState } from 'react';
import type { BoardData } from '../../parsers/types';
import { boardLimits, buildLedger } from '../../sequencer/board-model';
import { activeBoardIdentity, caseStore, useCaseStore } from '../../sequencer/case-store';
import { investigate } from '../../sequencer/diagnose';
import { EVIDENCE_LABEL, type EvidenceClass } from '../../sequencer/evidence';
import { BENCH_LABEL } from '../../sequencer/desk';
import { buildReport } from '../../sequencer/report';
import { sameBoard, toSchemaCase, type RepairCase } from '../../sequencer/repair-case';
import { Empty, EvidenceTag } from './shared';

function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function Field({ label, value, onSave, area }: { label: string; value: string; onSave: (v: string) => void; area?: boolean }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setText(value); }
  const p = { value: text, onChange: (e: { target: { value: string } }) => setText(e.target.value), onBlur: () => { if (text !== value) onSave(text.trim()); } };
  return <label>{label}{area ? <textarea rows={3} {...p} /> : <input {...p} />}</label>;
}

function CaseDetail({ c, board, fileName }: { c: RepairCase; board: BoardData | null; fileName: string }) {
  const { link, syncState, syncMessage, deskToConfirm, bench } = useCaseStore();
  const known = link?.ticket === c.ticket ? (Object.keys(BENCH_LABEL) as (keyof typeof BENCH_LABEL)[]).filter(k => bench[k]) : [];
  const [note, setNote] = useState('');
  const [cls, setCls] = useState<EvidenceClass>('HYPOTHESIS');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const patch = (x: Partial<RepairCase>) => caseStore.patch(c.id, x);
  const here = !!board && (!c.board || sameBoard(c.board, { fileName, format: board.format, sha256: null }));
  const report = () => {
    const nets = [...new Set(c.measurements.map(m => m.net).filter((n): n is string => !!n))];
    const invs = here ? nets.flatMap(n => investigate(board!, n, c.measurements) ?? []) : [];
    download(`${c.ticket ?? c.id}-report.html`, buildReport(c, invs, here ? boardLimits(board!) : ['The board file was not open, so circuit facts are left out.']), 'text/html');
  };
  const linked = link?.ticket === c.ticket && !!link?.grant && !deskToConfirm;
  return (
    <section data-testid="dx-case">
      {c.ticket && <p className="dx-ticket"><b translate="no">{c.ticket}</b> <span>{syncMessage || (linked ? 'Linked to the Service Desk' : 'Open the board from the ticket to send this case')}</span>
        {linked && <button type="button" className="dx-btn dx-btn-main" disabled={syncState === 'busy'} data-testid="dx-sync" onClick={() => void caseStore.sync()}>Save to ticket</button>}
        {linked && <a className="dx-btn" data-testid="dx-back" href={`${link!.desk}/#/t/${encodeURIComponent(c.ticket!)}/board`}>Back to ticket</a>}</p>}
      <div className="dx-form">
        <Field label="Reported fault" value={c.symptom} onSave={v => patch({ symptom: v })} area />
        <Field label="Device type" value={c.family === 'unknown' ? '' : c.family} onSave={v => patch({ family: v || 'unknown' })} />
        <Field label="Model" value={c.model ?? ''} onSave={v => patch({ model: v || null })} />
        <Field label="Board number" value={c.boardId ?? ''} onSave={v => patch({ boardId: v || null })} />
        <Field label="Board revision" value={c.revision ?? ''} onSave={v => patch({ revision: v || null })} />
        <Field label="Technician" value={c.technician ?? ''} onSave={v => patch({ technician: v || null })} />
      </div>
      {known.length > 0 && <><h4 className="dx-h">From the ticket</h4><dl className="dx-dl" data-testid="dx-bench">{known.map(k => <Fragment key={k}><dt>{BENCH_LABEL[k]}</dt><dd>{bench[k]}</dd></Fragment>)}</dl></>}
      <p className="dx-notes">{c.board ? <>Board file: <span translate="no">{c.board.fileName}</span></> : 'No board file yet. The first reading sets it.'} · {c.measurements.length} readings</p>
      <h4 className="dx-h">Notes</h4>
      {c.claims.length > 0 && <ul className="dx-claims">{c.claims.map(k => <li key={k.id}><EvidenceTag evidence={k.evidence} /><span className="dx-claim-text">{k.statement}</span></li>)}</ul>}
      <div className="dx-form">
        <label>New note<textarea rows={2} value={note} onChange={e => setNote(e.target.value)} /></label>
        <label>How sure
          <select value={cls} onChange={e => setCls(e.target.value as EvidenceClass)}>{(Object.keys(EVIDENCE_LABEL) as EvidenceClass[]).map(k => <option key={k} value={k}>{EVIDENCE_LABEL[k]}</option>)}</select></label>
        <button type="button" className="dx-btn" disabled={!note.trim()} onClick={() => { caseStore.addClaim({ statement: note.trim(), evidence: cls, basis: `Technician note${c.technician ? ` by ${c.technician}` : ''}`, author: 'technician' }); setNote(''); }}>Add note</button>
        <Field label="Conclusion" value={c.conclusion ?? ''} onSave={v => patch({ conclusion: v || null })} area />
      </div>
      <div className="dx-actions">
        <button type="button" className="dx-btn" data-testid="dx-report" onClick={report}>Download report</button>
        <button type="button" className="dx-btn" data-testid="dx-export" onClick={() => download(`${c.id}.json`, JSON.stringify(toSchemaCase(c), null, 2), 'application/json')}>Export case</button>
        <button type="button" className="dx-btn" onClick={() => patch({ status: c.status === 'open' ? 'closed' : 'open' })}>{c.status === 'open' ? 'Close case' : 'Reopen case'}</button>
        {confirmDelete
          ? <><button type="button" className="dx-btn dx-btn-danger" onClick={() => void caseStore.remove(c.id)}>Delete this case and its readings</button><button type="button" className="dx-btn" onClick={() => setConfirmDelete(false)}>Keep</button></>
          : <button type="button" className="dx-btn" onClick={() => setConfirmDelete(true)}>Delete case</button>}
      </div>
    </section>
  );
}

export function CasesTab({ board, fileName }: { board: BoardData | null; fileName: string }) {
  const { cases, current } = useCaseStore();
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const ledger = async () => {
    const id = await activeBoardIdentity();
    if (board && id) download(`${fileName}.ledger.json`, JSON.stringify(buildLedger(board, { ...id, formatVersion: board.formatVersion ?? null })), 'application/json');
  };
  return (
    <>
      <div className="dx-actions">
        <button type="button" className="dx-btn" data-testid="dx-new-case" onClick={() => caseStore.create()}>New case</button>
        <button type="button" className="dx-btn" onClick={() => file.current?.click()}>Import case</button>
        {board && <button type="button" className="dx-btn" onClick={() => void ledger()} title="Component, pin and net list for the Circuit Sequencer tools">Export board data</button>}
        <input ref={file} type="file" accept=".json,application/json" hidden data-testid="dx-import" onChange={async e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try { caseStore.importJson(await f.text()); setError(''); } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
        }} />
      </div>
      {error && <p className="dx-problems" role="alert">{error}</p>}
      {current ? <CaseDetail key={current.id} c={current} board={board} fileName={fileName} /> : <Empty>No case is open.</Empty>}
      <h4 className="dx-h">Saved on this device ({cases.length})</h4>
      <ul className="dx-caselist">
        {cases.map(c => (
          <li key={c.id}><button type="button" aria-current={c.id === current?.id} onClick={() => caseStore.select(c.id)}>
            <b>{c.ticket ?? (c.symptom || 'No fault recorded')}</b>
            <small>{[c.model, c.boardId, `${c.measurements.length} readings`, c.status, c.updatedAt.slice(0, 10)].filter(Boolean).join(' · ')}</small>
          </button></li>
        ))}
      </ul>
    </>
  );
}
