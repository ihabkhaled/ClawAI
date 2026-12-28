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
  /** The alert id: one snapshot per alert. */
  _id: string;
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
  /** Inserts only: a second snapshot of the same alert changes nothing. */
  insert(document: AlertEvidenceDocument): Promise<void>;
  /** Snapshots taken (not skipped) since `since`, for the hourly cap. */
  countSince(since: Date): Promise<number>;
  claimDue(
    now: Date,
    staleBefore: Date,
    maxAttempts: number,
  ): Promise<AlertEvidenceDocument | null>;
  abandonExhausted(staleBefore: Date, maxAttempts: number): Promise<void>;
  finish(id: string, patch: Partial<AlertEvidenceDocument>): Promise<void>;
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
