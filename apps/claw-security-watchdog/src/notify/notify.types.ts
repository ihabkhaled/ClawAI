import type {
  WatchdogAlertRecordDocument,
  WatchdogAlertSummary,
} from '../alerting/types/alerting.types';

export interface FamilyCount {
  name: string;
  count: number;
}

export interface ServedRequest {
  source: string;
  summary: string;
  at: string;
}

/** What happened between two moments, counted from the stored events. */
export interface PeriodStats {
  attackRequests: number;
  addresses: number;
  served: number;
  /** Server error, unknown or any outcome that is not a known "got nothing back". */
  needsReview: number;
  banned: number;
  topFamilies: FamilyCount[];
  servedRequests: ServedRequest[];
  monitoringGaps: number;
  gapSummaries: string[];
}

export interface OpenAlertCounts {
  open: number;
  openHigh: number;
}

/** A plain-text report: one subject and its lines. */
export interface NotifyReport {
  subject: string;
  lines: string[];
}

export type NotifyClockKey = 'digest' | 'digest-early' | 'weekly' | 'self-test-alarm';

/** A message that can be sent again. `batchId` names the alerts waiting in `digesting` for it. */
export type OutboxMessage =
  | { type: 'alert' | 'reminder'; alert: WatchdogAlertSummary }
  | { type: 'digest'; alerts: readonly WatchdogAlertSummary[]; lead: string; batchId: string }
  | { type: 'report'; report: NotifyReport; batchId?: string };

export interface OutboxEntry {
  _id: string;
  message: OutboxMessage;
  /** How many sends have failed so far. */
  failures: number;
  nextAttemptAt: Date;
}

export interface SendOutboxPort {
  add(entry: OutboxEntry): Promise<void>;
  /** Removes and returns one entry whose time has come, or null. */
  takeDue(now: Date): Promise<OutboxEntry | null>;
  /** An `email-failed` alert whose retry was delivered. */
  markAlertSent(alertId: string, at: Date): Promise<void>;
}

export interface NotifyStorePort {
  readPeriodStats(from: Date, to: Date): Promise<PeriodStats>;
  readOpenAlertCounts(): Promise<OpenAlertCounts>;
  getLastSent(key: NotifyClockKey): Promise<Date | null>;
  setLastSent(key: NotifyClockKey, at: Date): Promise<void>;
  /** A low alert with a served request is waiting for the digest. */
  hasPendingServedAlert(): Promise<boolean>;
  /** Failed self-test runs recorded since `since`. */
  countSelfTestFailures(since: Date): Promise<number>;
  /**
   * Marks and returns high alerts notified between `notBefore` and `notAfter` and still not
   * acknowledged, snoozed or resolved. An alert is returned once per notification.
   */
  claimReminders(
    now: Date,
    notBefore: Date,
    notAfter: Date,
    limit: number,
  ): Promise<WatchdogAlertRecordDocument[]>;
}
