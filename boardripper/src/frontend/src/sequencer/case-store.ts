/** Repair cases on this device (IndexedDB) and the ticket link. Board files
 *  are never stored here or sent anywhere; a case keeps the file's name and
 *  hash. */
import { Emitter } from '../store/emitter';
import { boardStore } from '../store/board-store';
import { createStoreHook } from '../hooks/createStoreHook';
import { log } from '../store/log-store';
import { fromImported, newCase, sameBoard, toSchemaCase, type CaseBoard, type CaseClaim, type RepairCase } from './repair-case';
import { judgementProblem, measurementProblems, parseReading, type Judgement, type Measurement, type MeasurementDraft } from './measurements';
import { deskMeasurements, isDeskReading, mergeDesk, type Bench } from './desk';
import { dropTicketLink, fetchContext, isTrustedDesk, sendCase, takeTicketLink, trustDesk, type TicketLink } from './ticket-link';

const DB = 'irepairlab-cases';
const STORE = 'cases';
const FULL_KEY = 'irepairlab-all-tools';
const CURRENT_KEY = 'irepairlab-current-case';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

const hashes = new WeakMap<File, Promise<string | null>>();
function fileHash(file: File): Promise<string | null> {
  let h = hashes.get(file);
  if (!h) {
    h = file.arrayBuffer()
      .then(b => crypto.subtle.digest('SHA-256', b))
      .then(d => [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join(''))
      .catch(() => null);
    hashes.set(file, h);
  }
  return h;
}

/** Identity of the board in the active tab, hashed when its bytes are here. */
export async function activeBoardIdentity(): Promise<CaseBoard | null> {
  const board = boardStore.board;
  if (!board) return null;
  const fileName = boardStore.fileName, format = board.format;
  const file = boardStore.getActiveFile();
  return { fileName, format, sha256: file ? await fileHash(file) : null };
}

class CaseStore extends Emitter {
  cases: RepairCase[] = [];
  currentId: string | null = null;
  link: TicketLink | null = null;
  /** A desk this device has not accepted yet; nothing is sent until it is. */
  deskToConfirm: string | null = null;
  syncState: 'idle' | 'busy' | 'saved' | 'error' = 'idle';
  syncMessage = '';
  /** Behavior recorded at the desk. Shown only; it is the desk's record, not this case's. */
  bench: Bench = {};
  /** What became of the part or net the ticket asked to see. */
  targetNote = '';
  error = '';
  private loading: Promise<void> | null = null;
  /** Writes run one after another, so a slow one cannot overwrite a newer. */
  private writes: Promise<void> = Promise.resolve();

  /** Opened from a ticket: only what is needed to take a reading, until the person asks for all tools. */
  private full = false;
  get simple(): boolean { return !!this.link && !this.full; }
  setFull(full: boolean): void {
    this.full = full;
    try { if (full) localStorage.setItem(FULL_KEY, '1'); else localStorage.removeItem(FULL_KEY); } catch { /* for this visit only */ }
    this.notify();
  }

  private timer: ReturnType<typeof setTimeout> | null = null;

  get current(): RepairCase | null { return this.cases.find(c => c.id === this.currentId) ?? null; }

  init(): Promise<void> {
    this.loading ??= this.load();
    return this.loading;
  }

  private async load(): Promise<void> {
    try {
      this.cases = (await withStore<RepairCase[]>('readonly', s => s.getAll())).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch (e) { this.error = `Saved cases could not be read: ${String(e)}`; log.ui.error(this.error); }
    try { this.currentId = localStorage.getItem(CURRENT_KEY); } catch { /* none */ }
    if (!this.current) this.currentId = null;
    try { this.full = localStorage.getItem(FULL_KEY) === '1'; } catch { /* simple first */ }
    this.link = takeTicketLink();
    // What could not be sent goes out when the internet is back.
    window.addEventListener('online', () => this.syncSoon());
    if (this.link) {
      const known = this.cases.find(c => c.ticket === this.link!.ticket && c.status === 'open');
      if (known) this.select(known.id); else this.create({ ticket: this.link.ticket });
      if (this.link.desk) {
        if (isTrustedDesk(this.link.desk)) void this.pullContext(); else this.deskToConfirm = this.link.desk;
      }
    }
    if (this.link?.part || this.link?.net) { boardStore.subscribe(() => this.showTarget()); this.showTarget(); }
    this.notify();
  }

  private shownOn = '';
  /** Select what the ticket asked for, once for each board file. */
  private showTarget(): void {
    const board = boardStore.board, link = this.link;
    if (!board || !link || this.shownOn === boardStore.fileName) return;
    this.shownOn = boardStore.fileName;
    const same = (a: string, b?: string) => !!b && a.toUpperCase() === b.toUpperCase();
    const part = board.parts.find(p => same(p.name, link.part))?.name, net = [...board.nets.keys()].find(n => same(n, link.net));
    const want = [link.part, link.net].filter(Boolean).join(' or ');
    this.targetNote = part || net ? `Showing ${part ?? net} from the ticket.` : `${want} is not on this board. Check that this is the right board file.`;
    // Not inside the store's own notification: selecting notifies again.
    if (part || net) queueMicrotask(() => { if (part) boardStore.focusPart(part); else boardStore.focusNet(net!); });
    this.notify();
  }

  acceptDesk(): void {
    if (!this.deskToConfirm) return;
    trustDesk(this.deskToConfirm);
    this.deskToConfirm = null;
    this.notify();
    void this.pullContext();
  }

  /** This case can be sent: the ticket's own link, and a desk this device accepted. */
  get linked(): boolean {
    const link = this.link;
    return !!link?.grant && !this.deskToConfirm && !!this.current && this.current.ticket === link.ticket;
  }

  private get waiting(): boolean {
    const c = this.current;
    // Cases from before automatic saving do not say; the desk matches repeated readings.
    return !!c && (c.unsent ?? (c.claims.length > 0 || c.measurements.some(m => !isDeskReading(m))));
  }

  /** Send what is new to the ticket by itself, a moment after the last change. */
  private syncSoon(): void {
    if (!this.linked || !this.waiting) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.sync(); }, 600);
  }

  rejectDesk(): void {
    this.deskToConfirm = null;
    this.link = this.link && { ...this.link, desk: null, grant: null };
    dropTicketLink();
    this.notify();
  }

  private async pullContext(): Promise<void> {
    const link = this.link;
    const c = this.current;
    if (!link || !c) return;
    this.setSync('busy', 'Reading the ticket');
    try {
      const x = await fetchContext(link);
      if (x.ticket.number !== link.ticket) throw new Error('The Service Desk answered for a different ticket.');
      const desk = deskMeasurements(x.readings ?? []);
      this.bench = x.bench ?? {};
      this.patch(c.id, {
        measurements: x.readings ? mergeDesk(this.current?.measurements ?? c.measurements, desk.readings) : c.measurements,
        family: c.family === 'unknown' ? x.device.family : c.family,
        model: c.model ?? x.device.model, boardId: c.boardId ?? x.device.board_number, revision: c.revision ?? x.device.board_revision,
        symptom: c.symptom || x.symptom, technician: c.technician ?? x.technician,
      }, false);
      this.setSync('idle', `Linked to ${link.ticket}${desk.readings.length ? `, ${desk.readings.length} readings from the desk` : ''}${desk.skipped ? ` (${desk.skipped} not usable here)` : ''}`);
      this.syncSoon();
    } catch (e) { this.setSync('error', e instanceof Error ? e.message : String(e)); }
  }

  async sync(): Promise<void> {
    const c = this.current, link = this.link;
    if (!c || !link || link.ticket !== c.ticket || this.deskToConfirm) return;
    // One at a time, so an older copy cannot arrive after a newer one.
    if (this.syncState === 'busy') { this.syncSoon(); return; }
    this.setSync('busy', 'Saving to the ticket');
    try {
      const r = await sendCase(link, { case: toSchemaCase({ ...c, measurements: c.measurements.filter(m => !isDeskReading(m)) }) });
      const now = this.cases.find(x => x.id === c.id);
      if (now === c) this.patch(c.id, { unsent: false }, false); else this.syncSoon();
      if (this.currentId !== c.id) { this.setSync('idle', ''); this.syncSoon(); return; }
      this.setSync('saved', `Saved on the ticket (${r.measurements} ${r.measurements === 1 ? 'reading' : 'readings'})`);
    } catch (e) { this.setSync('error', e instanceof Error ? e.message : String(e)); }
  }

  private setSync(state: CaseStore['syncState'], message: string): void { this.syncState = state; this.syncMessage = message; this.notify(); }

  select(id: string | null): void {
    this.currentId = id;
    try { if (id) localStorage.setItem(CURRENT_KEY, id); else localStorage.removeItem(CURRENT_KEY); } catch { /* not remembered */ }
    if (this.syncState !== 'busy') { this.syncState = 'idle'; this.syncMessage = ''; }
    this.notify();
  }

  create(init: Partial<RepairCase> = {}): RepairCase {
    const c = newCase(init);
    this.cases = [c, ...this.cases];
    this.save(c);
    this.select(c.id);
    // Ask the browser not to evict the cases when storage runs low.
    void navigator.storage?.persist?.().catch(() => false);
    return c;
  }

  /** own: written here, so the ticket does not have it yet. */
  patch(id: string, change: Partial<RepairCase>, own = true): void {
    const old = this.cases.find(c => c.id === id);
    if (!old) return;
    const c = { ...old, ...change, ...(own ? { unsent: true } : {}), id, updatedAt: new Date().toISOString() };
    this.cases = this.cases.map(x => x.id === id ? c : x);
    if (own && this.syncState === 'saved') { this.syncState = 'idle'; this.syncMessage = ''; }
    this.save(c);
    this.notify();
    if (own && id === this.currentId) this.syncSoon();
  }

  private save(c: RepairCase): void {
    this.writes = this.writes
      .then(() => withStore('readwrite', s => s.put(c)))
      .then(() => { if (this.error) { this.error = ''; this.notify(); } })
      .catch(e => { this.error = `Not saved on this device: ${String(e)}. Export the case before closing.`; log.ui.error(this.error); this.notify(); });
  }

  async remove(id: string): Promise<void> {
    await this.writes;
    await withStore('readwrite', s => s.delete(id));
    this.cases = this.cases.filter(c => c.id !== id);
    if (this.currentId === id) this.select(null);
    this.notify();
  }

  /** Record a reading, or return what is wrong with it. */
  async addMeasurement(d: MeasurementDraft, now = new Date()): Promise<string[]> {
    const problems = measurementProblems(d);
    if (problems.length) return problems;
    const board = await activeBoardIdentity();
    let c = this.current ?? this.create();
    if (board && c.board && !sameBoard(board, c.board)) return [`This case is for ${c.board.fileName}. Open that board, or start a new case for ${board.fileName}.`];
    const reading = parseReading(d.text, d.kind)!;
    const { text: _text, ...rest } = d;
    const m: Measurement = { ...rest, reading, id: `m${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 5)}`, at: now.toISOString(), boardFile: board?.fileName ?? null, boardSha256: board?.sha256 ?? null };
    c = this.cases.find(x => x.id === c.id)!;
    this.patch(c.id, { measurements: [...c.measurements, m], board: c.board ?? board, technician: c.technician ?? d.technician });
    return [];
  }

  /** Judge a reading taken here, or change the judgement or the note. The value itself never changes. */
  judge(id: string, judgement: Judgement | null, note?: string | null): string | null {
    const c = this.current, m = c?.measurements.find(x => x.id === id);
    if (!c || !m || isDeskReading(m)) return null;
    const next = { ...m, judgement, note: note === undefined ? m.note : note };
    const problem = judgementProblem(judgement, m.reference, next.note);
    if (!problem && ((m.judgement ?? null) !== judgement || m.note !== next.note)) this.patch(c.id, { measurements: c.measurements.map(x => x.id === id ? next : x) });
    return problem;
  }

  /** Waits until everything is written on this device. False: it could not be; `error` says why. */
  async written(): Promise<boolean> { await this.writes; return !this.error; }

  addClaim(claim: Omit<CaseClaim, 'id' | 'at'>): void {
    const c = this.current ?? this.create();
    this.patch(c.id, { claims: [...c.claims, { ...claim, id: `C${c.claims.length + 1}-${Date.now().toString(36)}`, at: new Date().toISOString() }] });
  }

  importJson(text: string): void {
    const c = fromImported(JSON.parse(text));
    if (this.cases.some(x => x.id === c.id)) c.id = `${c.id}-imported-${Date.now().toString(36)}`;
    c.unsent = true;
    this.cases = [c, ...this.cases];
    this.save(c);
    this.select(c.id);
    this.syncSoon();
  }
}

export const caseStore = new CaseStore();

export const useCaseStore = createStoreHook(caseStore, () => ({
  cases: caseStore.cases, current: caseStore.current, link: caseStore.link, deskToConfirm: caseStore.deskToConfirm, linked: caseStore.linked, simple: caseStore.simple,
  bench: caseStore.bench, targetNote: caseStore.targetNote,
  syncState: caseStore.syncState, syncMessage: caseStore.syncMessage, error: caseStore.error,
}));
