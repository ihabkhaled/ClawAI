import type { SessionStateLookup } from '../alerting/http/session-state-lookup';
import type { RESOLUTIONS } from './triage.constants';

export type Resolution = (typeof RESOLUTIONS)[number];

export interface StoredNote {
  id: string;
  text: string;
  authorId: string;
  at: Date;
}

export interface StoredResolution {
  resolution: Resolution;
  reason: string;
  authorId: string;
  at: Date;
  /** The alert's detector kind and matched pattern, copied so the report outlives the alert. */
  kind: string;
  pattern: string | null;
}

/** One document per alert that was ever triaged; `_id` is the alert id. */
export interface TriageDocument {
  _id: string;
  notes?: StoredNote[];
  snooze?: { until: Date; authorId: string; at: Date };
  resolution?: StoredResolution;
}

export interface SuppressionRule {
  id: string;
  kind: string;
  source: string | null;
  pathPrefix: string | null;
  reason: string;
  authorId: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedBy: string | null;
  hits: number;
}

/** What a rule is matched against. */
export interface SuppressionSubject {
  kind: string | null;
  source: string | null;
  path: string | null;
  /** null / undefined: the alert is not about an HTTP request. Any other value must be a known no-content outcome. */
  outcome: string | null | undefined;
}

export interface NewSuppression {
  kind: string;
  source: string | null;
  pathPrefix: string | null;
  reason: string;
  days: number;
}

export type TriageAction =
  | 'note-added'
  | 'snoozed'
  | 'resolved'
  | 'bulk-acknowledged'
  | 'suppression-created'
  | 'suppression-revoked';

export interface TriageAuditEntry {
  action: TriageAction;
  targetIds: string[];
  adminId: string;
  at: Date;
}

export interface AlertFacts {
  kind: string;
  pattern: string | null;
}

export interface TriageRepositoryPort {
  /** null when no such alert exists. */
  findAlert(id: string): Promise<AlertFacts | null>;
  findTriage(alertId: string): Promise<TriageDocument | null>;
  /** Returns the alert's notes after the push, oldest first. */
  addNote(alertId: string, note: StoredNote): Promise<StoredNote[]>;
  setSnooze(alertId: string, snooze: NonNullable<TriageDocument['snooze']>): Promise<void>;
  setResolution(alertId: string, resolution: StoredResolution): Promise<void>;
  /** Acknowledges the still-open alerts among `ids`; returns how many changed. */
  acknowledgeAlerts(ids: string[], adminId: string, at: Date): Promise<number>;
  listFalsePositives(): Promise<StoredResolution[]>;
  listSuppressions(): Promise<SuppressionRule[]>;
  listActiveSuppressions(now: Date): Promise<SuppressionRule[]>;
  insertSuppression(rule: SuppressionRule): Promise<void>;
  findSuppression(id: string): Promise<SuppressionRule | null>;
  /** null when the rule does not exist or was already revoked. */
  revokeSuppression(id: string, adminId: string, at: Date): Promise<SuppressionRule | null>;
  addSuppressionHit(id: string): Promise<void>;
  recordAudit(entry: TriageAuditEntry): Promise<void>;
}

export interface TriageDeps {
  repository: TriageRepositoryPort;
  sessions: SessionStateLookup;
  now: () => Date;
}
