/* eslint-disable i18n/no-literal-text -- English only for now, see shared.tsx */
import { useMemo, useState } from 'react';
import type { BoardData } from '../../parsers/types';
import { boardStore } from '../../store/board-store';
import { isGroundNet, isNoConnect, netView } from '../../sequencer/board-model';
import { bridges, findPath, type Bridge } from '../../sequencer/graph';
import { Empty, EvidenceTag, NetButton } from './shared';

const ROW = 34, W = 320, MAX_ROWS = 16;

/** Fixed-size SVG: never more than MAX_ROWS rows whatever the net's size. */
function NetGraph({ board, net }: { board: BoardData; net: string }) {
  const { rows, ground, others } = useMemo(() => {
    const all = bridges(board, net);
    const rows = all.filter(b => !isGroundNet(b.farNet));
    const two = new Set(all.map(b => b.partIndex));
    return { rows, ground: all.length - rows.length, others: (netView(board, net)?.components ?? []).filter(c => !two.has(c.partIndex)) };
  }, [board, net]);
  type Row = { key: string; label: string; far: string | null; go: () => void; bridge?: Bridge };
  const list: Row[] = [
    ...rows.map(b => ({ key: `b${b.partIndex}`, label: b.refdes, far: b.farNet, bridge: b, go: () => boardStore.previewPart(b.refdes) })),
    ...others.map(c => ({ key: `c${c.partIndex}`, label: `${c.refdes} (${c.pinIndices.length})`, far: null, go: () => boardStore.previewPart(c.refdes) })),
  ];
  const shown = list.slice(0, MAX_ROWS);
  const lines = shown.length + (ground ? 1 : 0) + (list.length > shown.length ? 1 : 0);
  const h = Math.max(1, lines) * ROW + 8;
  const cut = (s: string, n: number) => s.length > n ? `${s.slice(0, n - 1)}…` : s;
  const y = (i: number) => 4 + i * ROW + ROW / 2;
  return (
    <svg className="dx-graph" viewBox={`0 0 ${W} ${h}`} role="group" aria-label={`Parts on ${net}`} data-testid="dx-graph">
      <line x1={6} y1={y(0)} x2={6} y2={y(Math.max(0, lines - 1))} className="dx-g-bus" />
      {shown.map((r, i) => (
        <g key={r.key}>
          <line x1={6} y1={y(i)} x2={26} y2={y(i)} className="dx-g-wire" />
          <g className="dx-g-node" role="button" tabIndex={0} aria-label={`Show ${r.label}`} onClick={r.go} onKeyDown={e => { if (e.key === 'Enter') r.go(); }}>
            <rect x={26} y={y(i) - 13} width={96} height={26} rx={4} /><text x={34} y={y(i) + 4}>{cut(r.label, 13)}</text>
          </g>
          {r.far && <>
            <line x1={122} y1={y(i)} x2={146} y2={y(i)} className="dx-g-wire" />
            <g className="dx-g-net" role="button" tabIndex={0} aria-label={`Go to net ${r.far}`} onClick={() => boardStore.focusNet(r.far!)} onKeyDown={e => { if (e.key === 'Enter') boardStore.focusNet(r.far!); }}>
              <rect x={146} y={y(i) - 13} width={168} height={26} rx={13} /><text x={156} y={y(i) + 4}>{cut(r.far, 23)}</text><title>{r.far}</title>
            </g>
          </>}
        </g>
      ))}
      {list.length > shown.length && <text x={26} y={y(shown.length) + 4} className="dx-g-note">{`${list.length - shown.length} more parts, listed under Inspect`}</text>}
      {ground > 0 && <text x={26} y={y(lines - 1) + 4} className="dx-g-note">{`${ground} two-pin parts from this net to ground`}</text>}
    </svg>
  );
}

export function TraceTab({ board, net }: { board: BoardData; net: string | null }) {
  const [to, setTo] = useState('');
  const q = to.trim().toUpperCase();
  const names = useMemo(() => [...board.nets.keys()].filter(n => !isNoConnect(n)), [board]);
  const target = q ? names.find(n => n.toUpperCase() === q) ?? null : null;
  const hints = useMemo(() => q.length < 2 || target ? [] : names.filter(n => n.toUpperCase().includes(q)).slice(0, 8), [names, q, target]);
  const path = useMemo(() => net && target ? findPath(board, net, target) : null, [board, net, target]);
  if (!net) return <Empty>Select a pin or a net to trace it.</Empty>;
  return (
    <>
      <h3 className="dx-title" translate="no">{net}</h3>
      <p className="dx-notes">Each line is a part on this net. Two-pin parts show the net on their other side. The drawing shows connection, not copper route or signal direction. <EvidenceTag evidence="SOURCE_VERIFIED" /></p>
      <NetGraph board={board} net={net} />
      <h4 className="dx-h">Path to another net</h4>
      <input className="dx-input" value={to} onChange={e => setTo(e.target.value)} placeholder="Net name" aria-label="Target net" autoCapitalize="characters" autoCorrect="off" spellCheck={false} data-testid="dx-path-to" />
      {hints.length > 0 && <div className="dx-hints">{hints.map(n => <button key={n} type="button" className="dx-link dx-mono" translate="no" onClick={() => setTo(n)}>{n}</button>)}</div>}
      {q && !target && hints.length === 0 && <Empty>No net has this name.</Empty>}
      {path && (path.hops
        ? path.hops.length === 0 ? <Empty>This is the same net.</Empty>
          : <ol className="dx-path" data-testid="dx-path">{path.hops.map(hop => (
              <li key={hop.partIndex}><NetButton net={hop.fromNet} /> through <button type="button" className="dx-link dx-mono" translate="no" onClick={() => boardStore.previewPart(hop.refdes)}>{hop.refdes}</button> to <NetButton net={hop.farNet} /></li>
            ))}</ol>
        : <Empty>{path.limited ? 'The search stopped at its size limit, so a path may still exist.' : 'No path through resistors, inductors, ferrites or fuses. The nets can still meet through an IC or transistor.'}</Empty>)}
    </>
  );
}
