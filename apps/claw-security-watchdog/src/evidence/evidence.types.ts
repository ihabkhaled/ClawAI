export type EvidenceState =
  'pending' | 'collecting' | 'collected' | 'partial' | 'unavailable' | 'skipped';

export type EvidenceReason =
  | 'not-configured'
  | 'service-unreachable'
  | 'timeout'
  | 'bad-response'
  | 'hourly-cap'
  | 'too-old'
  | 'store-error';

export type EvidenceMatch = 'request-id' | 'source-address' | 'service-error';

/** One row of the log window: the safe fields server-logs returns, never a raw line. */
export interface LogRow {
  time: string;
  service: string;
  level: string;
  status?: number;
  method?: string;
  route?: string;
  requestId?: string;
  userId?: string;
  username?: string;
  email?: string;
  ip?: string;
  code?: string;
  statement?: { verb: string; tables: string[] };
}

export type EvidenceRow = LogRow & { match: EvidenceMatch };

export interface AlertEvidenceDocument {
  /**
   * The alert id: one snapshot row per alert, replaced when the alert is reopened (ADR-333).
   * `take` tells how many snapshots that row has stood for, so the hourly cap counts every take.
   */
  _id: string;
  /** The alert's take this snapshot belongs to: 1 for the first, +1 per reopen. */
  take: number;
  /**
   * When a take was asked for, oldest first, pruned to the last hour. The hourly cap counts
   * these rather than rows, so a reopened take counts even though it replaced an earlier one.
   * Absent on rows written before this field existed: those count by `createdAt`.
   */
  takenAt?: Date[];
  state: EvidenceState;
  reason: EvidenceReason | null;
  eventAt: Date;
  dueAt: Date;
  createdAt: Date;
  claimedAt: Date | null;
  collectedAt: Date | null;
  requestId: string | null;
  source: string | null;
  database: string | null;
  attempts: number;
  rows: EvidenceRow[];
  truncated: boolean;
}

export interface LogEvidenceView {
  state: EvidenceState | 'not-taken';
  reason: EvidenceReason | null;
  collectedAt: string | null;
  truncated: boolean;
  rows: EvidenceRow[];
}

export interface EvidenceLimits {
  enabled: boolean;
  delaySeconds: number;
  windowSeconds: number;
  maxRows: number;
  maxKilobytes: number;
  maxPerHour: number;
  timeoutSeconds: number;
  maxAttempts: number;
}

export interface EvidenceStorePort {
  /** Inserts only: a second snapshot of the same open alert changes nothing. */
  insert(document: AlertEvidenceDocument): Promise<void>;
  /**
   * A reopened alert: the fresh snapshot replaces the row even while it is being collected.
   * The replacement is `pending` with no claim, so that run's late `finish` no longer matches.
   */
  replace(document: AlertEvidenceDocument): Promise<void>;
  /** Takes since `since`, for the hourly cap: one per take, not per row. */
  countSince(since: Date): Promise<number>;
  claimDue(
    now: Date,
    staleBefore: Date,
    maxAttempts: number,
  ): Promise<AlertEvidenceDocument | null>;
  abandonExhausted(staleBefore: Date, maxAttempts: number): Promise<void>;
  /** Writes only while the row is still collecting under `claimedAt`: a late result never wins. */
  finish(id: string, claimedAt: Date, patch: Partial<AlertEvidenceDocument>): Promise<void>;
  find(id: string): Promise<AlertEvidenceDocument | null>;
}

export interface WindowQuery {
  from: Date;
  to: Date;
  services: string[];
  requestId?: string;
}

export interface WindowResult {
  rows: LogRow[];
  truncated: boolean;
}

export type WindowRead = (query: WindowQuery, timeoutMs: number) => Promise<WindowResult>;
