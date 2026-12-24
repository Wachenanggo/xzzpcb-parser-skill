/**
 * Link to a Service Desk ticket. The desk opens
 *   <viewer>/?ticket=IRL-2026-0001#desk=https://desk.example&grant=<token>
 * The grant is one ticket's short-lived permission. It travels in the URL
 * fragment (never sent to the host of this page), is taken out of the address
 * bar at once, and lives in sessionStorage only. The first time a desk address
 * is seen the technician has to accept it, because the case is sent there.
 */
import type { Bench, DeskReading } from './desk';

const SESSION_KEY = 'irepairlab-ticket-link';
const TRUSTED_KEY = 'irepairlab-trusted-desks';
export const TICKET_RE = /^[A-Z]{2,6}-\d{4}-\d{1,7}$/;

/** `part` and `net` name what the desk wants shown once the board is open. */
export interface TicketLink { ticket: string; desk: string | null; grant: string | null; part?: string; net?: string }

export interface TicketContext {
  ticket: { number: string; status: string };
  device: { family: string; model: string | null; board_number: string | null; board_revision: string | null };
  symptom: string;
  technician: string | null;
  /** Newer desks also send what is known at the bench. */
  bench?: Bench;
  readings?: DeskReading[];
}

/** https only, bare origin; http is allowed for localhost while testing. */
export function deskOrigin(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.username || u.password) return null;
    return u.protocol === 'https:' || (local && u.protocol === 'http:') ? u.origin : null;
  } catch { return null; }
}

export function parseTicketLink(search: string, hash: string): TicketLink | null {
  const q = new URLSearchParams(search);
  const ticket = q.get('ticket')?.trim().toUpperCase() ?? '';
  if (!TICKET_RE.test(ticket)) return null;
  const f = new URLSearchParams(hash.replace(/^#/, ''));
  const desk = deskOrigin(f.get('desk'));
  const grant = f.get('grant');
  const part = q.get('part')?.trim().slice(0, 80), net = q.get('net')?.trim().slice(0, 80);
  return { ticket, desk: desk && grant ? desk : null, grant: desk && grant && /^[\w-]{20,200}$/.test(grant) ? grant : null, ...(part ? { part } : {}), ...(net ? { net } : {}) };
}

/** Read the link from the address bar once, then clean the address bar. */
export function takeTicketLink(): TicketLink | null {
  const link = parseTicketLink(location.search, location.hash);
  if (link) {
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(link)); } catch { /* private mode: link lasts until reload */ }
    const q = new URLSearchParams(location.search);
    for (const k of ['ticket', 'part', 'net']) q.delete(k);
    const rest = q.toString();
    history.replaceState(history.state, '', location.pathname + (rest ? `?${rest}` : ''));
    return link;
  }
  try {
    const v = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as TicketLink | null;
    return v && TICKET_RE.test(v.ticket) ? { ...v, desk: deskOrigin(v.desk) } : null;
  } catch { return null; }
}

export function dropTicketLink(): void {
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* nothing stored */ }
}

export function isTrustedDesk(origin: string): boolean {
  try { return (JSON.parse(localStorage.getItem(TRUSTED_KEY) ?? '[]') as unknown[]).includes(origin); } catch { return false; }
}
export function trustDesk(origin: string): void {
  try {
    const list = JSON.parse(localStorage.getItem(TRUSTED_KEY) ?? '[]') as string[];
    if (!list.includes(origin)) localStorage.setItem(TRUSTED_KEY, JSON.stringify([...list, origin]));
  } catch { /* asked again next time */ }
}

async function call<T>(link: TicketLink, method: string, path: string, body?: unknown): Promise<T> {
  if (!link.desk || !link.grant) throw new Error('This ticket link has no Service Desk access. Open the board from the ticket again.');
  let res: Response;
  try {
    res = await fetch(`${link.desk}/api/v1/integrations/boardviewer/${path}`, {
      method, credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { Authorization: `Bearer ${link.grant}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new Error('Could not reach the Service Desk. The case is safe on this device; try again when you are online.'); }
  if (res.status === 401) throw new Error('The ticket link has expired. Open the board from the ticket again. The case is safe on this device.');
  const data = await res.json().catch(() => null) as { error?: { message?: string } | string } | null;
  if (!res.ok) throw new Error((typeof data?.error === 'string' ? data.error : data?.error?.message) ?? `Service Desk error ${res.status}`);
  return data as T;
}

export const fetchContext = (link: TicketLink) => call<TicketContext>(link, 'GET', 'context');
export const sendCase = (link: TicketLink, payload: unknown) => call<{ saved_at: string; measurements: number }>(link, 'PUT', 'case', payload);
