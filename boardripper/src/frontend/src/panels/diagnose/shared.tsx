/* eslint-disable i18n/no-literal-text -- the diagnostic workspace is English only for now (see INTEGRATION_HANDOFF.md) */
import { useMemo, useState, type ReactNode } from 'react';
import type { BoardData } from '../../parsers/types';
import { isNoConnect } from '../../sequencer/board-model';
import { boardStore } from '../../store/board-store';
import { EVIDENCE_LABEL, EVIDENCE_MEANING, type Claim, type EvidenceClass } from '../../sequencer/evidence';

export function EvidenceTag({ evidence }: { evidence: EvidenceClass }) {
  return <span className={`dx-ev dx-ev-${evidence.toLowerCase()}`} title={EVIDENCE_MEANING[evidence]}>{EVIDENCE_LABEL[evidence]}</span>;
}

export function ClaimList({ claims, title }: { claims: Claim[]; title: string }) {
  if (!claims.length) return null;
  return (
    <section>
      <h4 className="dx-h">{title}</h4>
      <ul className="dx-claims">
        {claims.map(c => (
          <li key={c.id}><EvidenceTag evidence={c.evidence} /><span className="dx-claim-text">{c.statement}</span><small>{c.basis}</small></li>
        ))}
      </ul>
    </section>
  );
}

export function NetButton({ net, children }: { net: string; children?: ReactNode }) {
  return <button type="button" className="dx-link dx-mono" translate="no" onClick={() => boardStore.focusNet(net)}>{children ?? net}</button>;
}

/** Go to one pin of one part. By index, so duplicate refdes in a pack work. */
export function PinButton({ partIndex, pinIndex, children }: { partIndex: number; pinIndex: number; children: ReactNode }) {
  return <button type="button" className="dx-link dx-mono" translate="no" onClick={() => boardStore.promotePartOnNet(partIndex, pinIndex)}>{children}</button>;
}

export function Empty({ children }: { children: ReactNode }) { return <p className="dx-empty">{children}</p>; }

/** Find a part or net without leaving the panel. */
export function FindBox({ board }: { board: BoardData }) {
  const [text, setText] = useState('');
  const q = text.trim().toUpperCase();
  const hits = useMemo(() => {
    if (!q) return [];
    const rank = (n: string) => { const i = n.toUpperCase().indexOf(q); return i < 0 ? -1 : n.length === q.length ? 0 : i === 0 ? 1 : 2; };
    const out: { name: string; net: boolean; rank: number }[] = [];
    const seen = new Set<string>();
    for (const p of board.parts) { const r = rank(p.name); if (r >= 0 && !seen.has(p.name)) { seen.add(p.name); out.push({ name: p.name, net: false, rank: r }); } }
    for (const n of board.nets.keys()) { const r = isNoConnect(n) ? -1 : rank(n); if (r >= 0) out.push({ name: n, net: true, rank: r }); }
    return out.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length || a.name.localeCompare(b.name)).slice(0, 8);
  }, [board, q]);
  const go = (h: { name: string; net: boolean } | undefined) => {
    if (!h) return;
    if (h.net) boardStore.focusNet(h.name); else boardStore.focusPart(h.name);
    setText('');
  };
  return (
    <form className="dx-find" role="search" onSubmit={e => { e.preventDefault(); go(hits[0]); }}>
      <input className="dx-input" type="search" value={text} onChange={e => setText(e.target.value)} placeholder="Find a part or net" aria-label="Find a part or net" autoCapitalize="characters" autoCorrect="off" spellCheck={false} data-testid="dx-find" />
      {q && <div className="dx-hints">{hits.length ? hits.map(h => <button key={`${h.net}${h.name}`} type="button" className="dx-link dx-mono" translate="no" onClick={() => go(h)}>{h.name}</button>) : <span className="dx-dim">Nothing on this board has this name.</span>}</div>}
    </form>
  );
}
