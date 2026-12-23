/* eslint-disable i18n/no-literal-text -- English only for now, see shared.tsx */
import { useMemo, useState } from 'react';
import type { BoardData } from '../../parsers/types';
import { pinDisplayId } from '../../parsers/types';
import { boardStore } from '../../store/board-store';
import { boardLimits, componentView, copperView, netView, type PinView } from '../../sequencer/board-model';
import { Empty, EvidenceTag, NetButton, PinButton } from './shared';

const PIN_CAP = 60;
const PART_CAP = 40;

function refText(p: PinView): string {
  return p.references.map(r => `${r.kind === 'diode' ? 'diode' : 'voltage'} ${r.open ? 'OL' : `${r.volts} V`}`).join(', ');
}

export function InspectTab({ board, partIndex, pinIndex, net }: { board: BoardData; partIndex: number | null; pinIndex: number | null; net: string | null }) {
  const part = useMemo(() => partIndex == null ? null : componentView(board, partIndex), [board, partIndex]);
  const nv = useMemo(() => net ? netView(board, net) : null, [board, net]);
  const copper = useMemo(() => net ? copperView(board, net) : null, [board, net]);
  const [allPins, setAllPins] = useState(false);
  const [allParts, setAllParts] = useState(false);

  if (!part && !nv) return (
    <>
      <Empty>Tap a component or pin on the board, or find one by name.</Empty>
      <h4 className="dx-h">What this file can and cannot tell</h4>
      <ul className="dx-notes">{boardLimits(board).map(l => <li key={l}>{l}</li>)}</ul>
    </>
  );
  const pins = part ? (allPins ? part.pins : part.pins.slice(0, PIN_CAP)) : [];
  return (
    <>
      {part && (
        <section data-testid="dx-component">
          <h3 className="dx-title" translate="no">{part.refdes}</h3>
          <dl className="dx-dl">
            <dt>Value</dt><dd translate="no">{part.value ?? 'not in file'}</dd>
            <dt>Part number</dt><dd translate="no">{part.partNumber ?? 'not in file'}</dd>
            {part.package && <><dt>Package</dt><dd translate="no">{part.package}</dd></>}
            {part.description && <><dt>Description</dt><dd translate="no">{part.description}</dd></>}
            <dt>Type</dt><dd>{part.kind === 'unknown' ? 'unknown' : <>{part.kind} <EvidenceTag evidence="INFERRED" /></>}</dd>
            {part.positionInferred && <><dt>Position</dt><dd>recovered from routing <EvidenceTag evidence="INFERRED" /></dd></>}
          </dl>
          <h4 className="dx-h">Pins ({part.pins.length})</h4>
          <table className="dx-table"><tbody>
            {pins.map(p => (
              <tr key={p.pinIndex} className={p.pinIndex === pinIndex ? 'dx-row-on' : undefined}>
                <td><button type="button" className="dx-link dx-mono" translate="no" onClick={() => boardStore.selectPin(part.partIndex, p.pinIndex)}>{p.pin}</button></td>
                <td>{p.net ? <NetButton net={p.net} /> : <span className="dx-dim">not connected</span>}</td>
                <td className="dx-dim" title={p.references.map(r => r.source).join('; ')}>{refText(p)}</td>
              </tr>
            ))}
          </tbody></table>
          {part.pins.length > PIN_CAP && <button type="button" className="dx-btn" onClick={() => setAllPins(v => !v)}>{allPins ? 'Show fewer pins' : `Show all ${part.pins.length} pins`}</button>}
        </section>
      )}
      {nv && copper && (
        <section data-testid="dx-net">
          <h3 className="dx-title" translate="no">{nv.net}</h3>
          {nv.description && <p className="dx-notes" translate="no">{nv.description}</p>}
          <dl className="dx-dl">
            <dt>Connection</dt><dd>{nv.pinCount} pins on {nv.components.length} components <EvidenceTag evidence="SOURCE_VERIFIED" /></dd>
            <dt>Name suggests</dt><dd>{nv.signalClass.toLowerCase()} <EvidenceTag evidence="INFERRED" /></dd>
            <dt>Copper</dt><dd>{copper.hasCopper ? `${copper.traces} segments, ${copper.vias} vias, ${copper.surfaces} pours${copper.layers.length ? ` (${copper.layers.join(', ')})` : ''}` : 'no copper in this file'}</dd>
          </dl>
          <h4 className="dx-h">Components on this net</h4>
          <ul className="dx-parts">
            {(allParts ? nv.components : nv.components.slice(0, PART_CAP)).map(c => (
              <li key={c.partIndex}>
                <PinButton partIndex={c.partIndex} pinIndex={c.pinIndices[0]}>{c.refdes}</PinButton>
                <span className="dx-dim" translate="no">{c.pinIndices.slice(0, 6).map(i => pinDisplayId(board.parts[c.partIndex].pins[i], i)).join(', ')}{c.pinIndices.length > 6 ? ` +${c.pinIndices.length - 6}` : ''}</span>
              </li>
            ))}
          </ul>
          {nv.components.length > PART_CAP && <button type="button" className="dx-btn" onClick={() => setAllParts(v => !v)}>{allParts ? 'Show fewer' : `Show all ${nv.components.length}`}</button>}
          <p className="dx-notes">Sharing a net does not show which part drives it or which part is faulty.</p>
        </section>
      )}
    </>
  );
}
