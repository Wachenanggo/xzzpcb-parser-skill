/**
 * Repair case: the record a technician keeps for one device. Exports the
 * shape of circuit-sequencer/schemas/repair_case.schema.json, so
 * `manage_repair_case.py validate` accepts the file, with the app's extra
 * fields under `irepairlab`.
 */
import { toSchemaEvidence, type EvidenceClass } from './evidence';
import { formatValue, JUDGEMENT_LABEL, KIND_LABEL, pointLabel, POWER_LABEL, type Measurement } from './measurements';

export interface CaseBoard { fileName: string; sha256: string | null; format: string }

export interface CaseClaim { id: string; at: string; statement: string; evidence: EvidenceClass; basis: string; author: 'app' | 'technician' }

export interface RepairCase {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: 'open' | 'closed';
  /** Service Desk ticket this case belongs to, if any. */
  ticket: string | null;
  family: string;
  model: string | null;
  boardId: string | null;
  revision: string | null;
  symptom: string;
  technician: string | null;
  /** Set by the first board used. Readings from any other file are refused. */
  board: CaseBoard | null;
  measurements: Measurement[];
  claims: CaseClaim[];
  conclusion: string | null;
  /** Recorded here and not yet on the ticket. Missing in cases from before automatic saving. */
  unsent?: boolean;
}

export function newCase(init: Partial<RepairCase> = {}): RepairCase {
  const now = new Date().toISOString();
  return {
    id: `repair-case-${now.replace(/[-:]/g, '').replace(/\..*/, 'Z')}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: now, updatedAt: now, status: 'open', ticket: null, family: 'unknown', model: null, boardId: null,
    revision: null, symptom: '', technician: null, board: null, measurements: [], claims: [], conclusion: null, ...init,
  };
}

/** Same physical file? By hash when both have one, else by name and format. */
export function sameBoard(a: CaseBoard, b: CaseBoard): boolean {
  if (a.sha256 && b.sha256) return a.sha256 === b.sha256;
  return a.fileName === b.fileName && a.format === b.format;
}

export function toSchemaCase(c: RepairCase) {
  const boardSource = c.board ? [{ source_id: 'S1', kind: 'boardview', filename: c.board.fileName, format: c.board.format, status: 'available', notes: c.board.sha256 ? `sha256:${c.board.sha256}` : 'hash not available' }] : [];
  const benchSource = c.measurements.length ? [{ source_id: 'M1', kind: 'measurement', filename: null, format: null, status: 'available', notes: 'Technician readings recorded in iRepairLab BV' }] : [];
  const ids = [...boardSource, ...benchSource].map(s => s.source_id);
  const backed = (e: EvidenceClass) => e === 'SOURCE_VERIFIED' || e === 'CROSS_CHECKED';
  return {
    case_id: c.id,
    device: { family: c.family.trim() || 'unknown', model: c.model, board_id: c.boardId, revision: c.revision },
    symptom: { description: c.symptom.trim() || 'Not yet recorded', context: null, target_subsystem: null },
    sources: [...boardSource, ...benchSource],
    claims: c.claims.map(k => ({
      claim_id: k.id, statement: k.statement,
      // A source-backed class with no source in the case is not source-backed.
      evidence_class: backed(k.evidence) && ids.length === 0 ? 'INFERRED' : toSchemaEvidence(k.evidence),
      source_ids: backed(k.evidence) ? ids : [], source_location: k.basis || null, confidence: 'not_assessed', alternatives: [],
    })),
    measurements: c.measurements.map(m => ({
      point: pointLabel(m), mode: m.kind, power_state: m.powerState, ground_reference: m.groundReference,
      result: m.kind === 'waveform' || m.kind === 'visual' ? m.reading.raw : `${formatValue(m.reading.value, m.reading.open, m.kind)} (typed: ${m.reading.raw})`,
      conditions: [POWER_LABEL[m.powerState], m.meterMode, m.setup, m.note].filter(Boolean).join('; '),
      source_reference: m.reference ? `${m.reference.raw} — ${m.reference.source}` : null,
      recorded_at_utc: m.at,
    })),
    knowledge_note: c.conclusion,
    irepairlab: c,
  };
}

const EVIDENCE = new Set(['SOURCE_VERIFIED', 'CROSS_CHECKED', 'INFERRED', 'HYPOTHESIS', 'UNKNOWN_CONFLICTED']);
const filled = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Port of validate_case() in manage_repair_case.py. */
export function validateSchemaCase(data: unknown): string[] {
  if (!obj(data)) return ['case must be a JSON object'];
  const errors: string[] = [];
  if (!filled(data.case_id)) errors.push('case_id must be a non-empty string');
  if (!obj(data.device) || !filled(data.device.family)) errors.push('device.family must be a non-empty string');
  if (!obj(data.symptom) || !filled(data.symptom.description)) errors.push('symptom.description must be a non-empty string');
  const list = (k: string): Record<string, unknown>[] => {
    const v = data[k];
    if (!Array.isArray(v)) { if (k !== 'measurements' || v !== undefined) errors.push(`${k} must be an array`); return []; }
    v.forEach((x, i) => { if (!obj(x)) errors.push(`${k}[${i}] must be an object`); });
    return v.filter(obj);
  };
  const sources = list('sources'), claims = list('claims'), measurements = list('measurements');
  const ids = sources.map(s => s.source_id);
  sources.forEach((s, i) => { if (!filled(s.source_id)) errors.push(`sources[${i}].source_id must be non-empty`); });
  if (new Set(ids).size !== ids.length) errors.push('duplicate source_id');
  claims.forEach((c, i) => {
    if (!filled(c.claim_id)) errors.push(`claims[${i}].claim_id must be non-empty`);
    if (!filled(c.statement)) errors.push(`claims[${i}].statement must be non-empty`);
    if (!EVIDENCE.has(String(c.evidence_class))) errors.push(`claims[${i}].evidence_class is invalid`);
    const refs = Array.isArray(c.source_ids) ? c.source_ids : [];
    for (const r of refs) if (!ids.includes(r)) errors.push(`claims[${i}] references unknown source_id: ${String(r)}`);
    if ((c.evidence_class === 'SOURCE_VERIFIED' || c.evidence_class === 'CROSS_CHECKED') && refs.length === 0) errors.push(`claims[${i}] source-backed evidence class requires at least one source_id`);
  });
  if (new Set(claims.map(c => c.claim_id)).size !== claims.length) errors.push('duplicate claim_id');
  measurements.forEach((m, i) => { for (const k of ['point', 'mode', 'power_state', 'result']) if (!filled(m[k])) errors.push(`measurements[${i}].${k} must be a non-empty string`); });
  return errors;
}

/** Read a case file this app exported. Files from the Python tool have no
 *  `irepairlab` block; only their identity and notes can be taken over. */
export function fromImported(data: unknown): RepairCase {
  const errors = validateSchemaCase(data);
  if (errors.length) throw new Error(`Not a valid repair case: ${errors[0]}`);
  const d = data as { case_id: string; device: { family: string; model?: string | null; board_id?: string | null; revision?: string | null }; symptom: { description: string }; knowledge_note?: string | null; irepairlab?: Partial<RepairCase> };
  const own = d.irepairlab;
  const readable = own && Array.isArray(own.measurements) && Array.isArray(own.claims)
    && own.measurements.every(m => obj(m) && filled(m.id) && filled(m.at) && m.kind in KIND_LABEL && m.powerState in POWER_LABEL && obj(m.reading) && typeof m.reading.raw === 'string' && (m.judgement == null || m.judgement in JUDGEMENT_LABEL));
  return newCase({
    ...(readable ? own : {}),
    id: d.case_id, family: d.device.family, model: d.device.model ?? null, boardId: d.device.board_id ?? null,
    revision: d.device.revision ?? null, symptom: d.symptom.description, conclusion: d.knowledge_note ?? null,
  });
}

