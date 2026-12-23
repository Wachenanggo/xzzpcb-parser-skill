/**
 * Evidence classes from Circuit Sequencer (docs/AGENT_QUICKSTART.md). Every
 * statement the diagnostic workspace shows carries one of these.
 *
 * The case schema (circuit-sequencer/schemas/repair_case.schema.json) folds
 * UNKNOWN and CONFLICTED into one value; the app keeps them apart and folds
 * them only on export.
 */
export type EvidenceClass =
  | 'SOURCE_VERIFIED' | 'CROSS_CHECKED' | 'INFERRED' | 'HYPOTHESIS' | 'UNKNOWN' | 'CONFLICTED';

export const EVIDENCE_LABEL: Record<EvidenceClass, string> = {
  SOURCE_VERIFIED: 'SOURCE-VERIFIED',
  CROSS_CHECKED: 'CROSS-CHECKED',
  INFERRED: 'INFERRED',
  HYPOTHESIS: 'HYPOTHESIS',
  UNKNOWN: 'UNKNOWN',
  CONFLICTED: 'CONFLICTED',
};

export const EVIDENCE_MEANING: Record<EvidenceClass, string> = {
  SOURCE_VERIFIED: 'Read directly from the board file or a recorded measurement',
  CROSS_CHECKED: 'Two independent sources agree',
  INFERRED: 'Engineering interpretation; the reason is given',
  HYPOTHESIS: 'Possible explanation that still needs a test',
  UNKNOWN: 'No source answers this',
  CONFLICTED: 'Sources or readings disagree',
};

export type SchemaEvidenceClass =
  'SOURCE_VERIFIED' | 'CROSS_CHECKED' | 'INFERRED' | 'HYPOTHESIS' | 'UNKNOWN_CONFLICTED';

export function toSchemaEvidence(c: EvidenceClass): SchemaEvidenceClass {
  return c === 'UNKNOWN' || c === 'CONFLICTED' ? 'UNKNOWN_CONFLICTED' : c;
}

export interface Claim {
  id: string;
  statement: string;
  evidence: EvidenceClass;
  /** Why this class: file, pin, net or the readings it rests on. */
  basis: string;
}
