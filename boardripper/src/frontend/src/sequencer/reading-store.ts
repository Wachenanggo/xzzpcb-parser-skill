/**
 * Which reading is open, and what is typed but not saved yet.
 *
 * There is one selection: the board's own (boardStore.selection). The panel
 * reads it, and opening a reading sets it. An open reading closes by itself as
 * soon as something else is selected on the board, so the form, the list and
 * the board cannot be about different pins.
 */
import { Emitter } from '../store/emitter';
import { boardStore } from '../store/board-store';
import { createStoreHook } from '../hooks/createStoreHook';
import type { BoardData } from '../parsers/types';
import { pinView } from './board-model';
import { caseStore } from './case-store';
import type { Judgement, Measurement, MeasurementKind, PowerState } from './measurements';

/** kind null: not chosen yet, so diode mode when the board file has diode readings. */
export interface FormState { kind: MeasurementKind | null; power: PowerState | ''; text: string; ground: string; setup: string; mode: string; refText: string; refSource: string; note: string; judgement: Judgement | null }
export const EMPTY_FORM: FormState = { kind: null, power: '', text: '', ground: '', setup: '', mode: '', refText: '', refSource: '', note: '', judgement: null };

export interface Spot { file: string; partIndex: number | null; pinIndex: number | null; net: string | null; label: string }
interface Draft { form: FormState; spot: Spot | null; readingId: string | null }

const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.trim().toUpperCase() === b.trim().toUpperCase();
export const spotKey = (s: Pick<Spot, 'file' | 'partIndex' | 'pinIndex' | 'net'>) => (s.partIndex === null && !s.net ? 'none' : `${s.file}|${s.partIndex ?? ''}|${s.pinIndex ?? ''}|${s.net ?? ''}`);
const typed = (f: FormState) => !!(f.text.trim() || f.note.trim() || f.refText.trim() || f.judgement);

/** Where a saved reading is on this board. Never a guess: null when the board, the part, the pin or its net is not the one that was measured. */
export function findOnBoard(board: BoardData, fileName: string, m: Pick<Measurement, 'refdes' | 'pin' | 'net' | 'boardFile' | 'spot'>): { partIndex: number; pinIndex: number | null } | { net: string } | null {
  if (m.boardFile && m.boardFile !== fileName) return null;
  const isPin = (partIndex: number, pinIndex: number) => {
    const p = pinView(board, partIndex, pinIndex);
    return !!p && same(p.refdes, m.refdes) && [p.pin, p.number, p.name].some(x => same(x, m.pin)) && (!m.net || !p.net || same(p.net, m.net));
  };
  if (m.refdes && m.pin) {
    if (m.spot && isPin(m.spot.part, m.spot.pin)) return { partIndex: m.spot.part, pinIndex: m.spot.pin };
    const hits: { partIndex: number; pinIndex: number }[] = [];
    board.parts.forEach((p, partIndex) => { if (same(p.name, m.refdes)) p.pins.forEach((_, pinIndex) => { if (isPin(partIndex, pinIndex)) hits.push({ partIndex, pinIndex }); }); });
    if (hits.length === 1) return hits[0];
    if (!hits.length) return null; // the pin is not there: showing its net would hide that
  } else if (m.refdes) {
    const parts = board.parts.flatMap((p, partIndex) => (same(p.name, m.refdes) ? [partIndex] : []));
    if (parts.length === 1) return { partIndex: parts[0], pinIndex: null };
  }
  const net = [...board.nets.keys()].find(n => same(n, m.net));
  return net ? { net } : null;
}

const formOf = (m: Measurement): FormState => ({
  kind: m.kind, power: m.powerState, text: m.reading.raw, ground: m.groundReference ?? '', setup: m.setup ?? '', mode: m.meterMode,
  refText: m.reference?.raw ?? '', refSource: m.reference?.source ?? '', note: m.note ?? '', judgement: m.judgement ?? null,
});

class ReadingStore extends Emitter {
  private openId: string | null = null;
  private drafts = new Map<string, Draft>();
  /** What stays the same from pin to pin: mode, power state, ground, set-up. */
  private base: FormState = EMPTY_FORM;
  /** The board's selection when the reading was opened. */
  private at = '';

  constructor() {
    super();
    boardStore.subscribe(() => { if (this.openId && this.selection() !== this.at) this.leave(); });
    caseStore.subscribe(() => { if (this.openId && !this.open) this.leave(); });
  }

  private selection(): string { const s = boardStore.selection; return JSON.stringify([boardStore.fileName, s.partIndex, s.pinIndex, s.highlightedNet]); }
  private leave(): void { this.openId = null; this.notify(); }

  get open(): Measurement | null { return caseStore.current?.measurements.find(m => m.id === this.openId) ?? null; }

  /** Open a saved reading: into the form, and its pin on the board. */
  openReading(m: Measurement): void {
    const board = boardStore.board;
    const place = board ? findOnBoard(board, boardStore.fileName, m) : null;
    this.openId = null; // the change of selection below is ours
    if (place && 'net' in place) boardStore.showNet(place.net);
    else if (place) boardStore.showPin(place.partIndex, place.pinIndex);
    else if (board) boardStore.selectPart(null); // no highlight is better than one on the wrong pin
    this.openId = m.id;
    this.at = this.selection();
    this.notify();
  }

  /** Leave the reading and the pin. */
  close(): void { this.openId = null; boardStore.selectPart(null); this.notify(); }
  /** Stay at the pin and take another reading there. */
  measureAgain(): void { this.leave(); }

  form(spot: Spot | null): FormState {
    const m = this.open;
    if (m) return this.drafts.get(`m:${m.id}`)?.form ?? formOf(m);
    const key = spot ? spotKey(spot) : 'none';
    // Typed before a pin was chosen: it belongs to the first pin that is chosen.
    return this.drafts.get(key)?.form ?? this.drafts.get('none')?.form ?? this.base;
  }

  change(spot: Spot | null, change: Partial<FormState>): void {
    const m = this.open, form = { ...this.form(spot), ...change };
    if (m) this.drafts.set(`m:${m.id}`, { form, spot: null, readingId: m.id });
    else {
      this.base = { ...EMPTY_FORM, kind: form.kind, power: form.power, ground: form.ground, setup: form.setup, mode: form.mode };
      this.drafts.delete('none');
      const key = spot ? spotKey(spot) : 'none';
      if (typed(form)) this.drafts.set(key, { form, spot, readingId: null }); else this.drafts.delete(key);
    }
    this.notify();
  }

  /** The test that was suggested, ready to be filled in. */
  prefill(form: FormState): void { this.openId = null; this.base = form; this.drafts.delete('none'); this.notify(); }

  /** Saved: what was typed is no longer waiting. By key, because another pin may be selected by now. */
  saved(key: string): void { this.drafts.delete(key); if (!key.startsWith('m:')) this.drafts.delete('none'); this.notify(); }
  key(spot: Spot | null): string { return this.openId ? `m:${this.openId}` : spot ? spotKey(spot) : 'none'; }

  /** Typed at another pin or in another reading of this board and case, and not saved. */
  waiting(current: string): { key: string; label: string; go: () => void }[] {
    const out: { key: string; label: string; go: () => void }[] = [];
    for (const [key, d] of this.drafts) {
      if (key === current || key === 'none') continue;
      if (d.readingId) {
        const m = caseStore.current?.measurements.find(x => x.id === d.readingId);
        if (m && ((m.judgement ?? null) !== d.form.judgement || (m.note ?? '') !== d.form.note.trim())) out.push({ key, label: `change to ${m.refdes ? `${m.refdes}${m.pin ? `.${m.pin}` : ''}` : m.net ?? 'a reading'}`, go: () => this.openReading(m) });
      } else if (d.spot && d.spot.file === boardStore.fileName) {
        const { partIndex, pinIndex, net, label } = d.spot;
        out.push({ key, label: d.form.text.trim() ? `${label}: ${d.form.text.trim()}` : label, go: () => { this.leave(); if (partIndex !== null) boardStore.showPin(partIndex, pinIndex); else if (net) boardStore.showNet(net); } });
      }
    }
    return out;
  }
  rev = 0;
  protected override notify(): void { this.rev++; super.notify(); }
}

export const readingStore = new ReadingStore();
export const useReadingStore = createStoreHook(readingStore, () => ({ rev: readingStore.rev, open: readingStore.open }));
