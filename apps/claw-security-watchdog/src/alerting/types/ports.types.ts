import type { NotifyReport } from '../../notify/notify.types';
import type {
  WatchdogAlertRecordDocument,
  WatchdogAlertRecordInput,
  WatchdogAlertSummary,
  WatchdogEventAlertOutcome,
} from './alerting.types';

/**
 * The minimal surface `AlertDispatcher`, `DigestScheduler` and the HTTP route handlers need from
 * the alerts store — never the concrete `WatchdogAlertStore` class directly. Lets tests inject a
 * small in-memory fake instead of mocking Mongo, the same pattern `src/retention/types.ts`'s
 * `RetentionRepository` uses.
 */
export interface WatchdogAlertStorePort {
  ensureIndexes(): Promise<void>;
  createIfNew(input: WatchdogAlertRecordInput): Promise<WatchdogAlertRecordDocument | null>;
  /**
   * Folds one event into its alert (one per dedupe key): inserts on first sight, else bumps the
   * counter. Returns null when this exact event was already counted (restart / re-poll).
   */
  recordEventOccurrence(input: WatchdogAlertRecordInput): Promise<WatchdogEventAlertOutcome | null>;
  claimForImmediateEmail(id: string): Promise<WatchdogAlertRecordDocument | null>;
  claimLowSeverityDigestBatch(
    digestBatchId: string,
    maxBatchSize?: number,
  ): Promise<WatchdogAlertRecordDocument[]>;
  markDigestSent(digestBatchId: string, sent?: boolean): Promise<void>;
  /** Unacknowledged high alerts still waiting for their immediate message, oldest first. */
  listPendingHigh(limit: number): Promise<WatchdogAlertRecordDocument[]>;
  /** Keeps a pending alert for the next over-budget summary instead of its own message. */
  holdForSummary(id: string): Promise<void>;
  /** Claims every held alert for one summary; finish it with `markDigestSent`. */
  claimHeldBatch(batchId: string): Promise<WatchdogAlertRecordDocument[]>;
  /** A pending alert a suppression rule covers: kept on the dashboard, sent nowhere. */
  markSuppressed(id: string): Promise<void>;
  /** An event no rule covers joined a suppressed alert: it may be sent again. */
  releaseSuppressed(id: string): Promise<void>;
  /** Auto-closes unacknowledged 'monitoring-gap' alerts last seen before `olderThan`. */
  resolveStaleMonitoringGaps(olderThan: Date): Promise<number>;
  /** Corrects an alert claimed as 'emailed' when the send was skipped or failed. */
  markEmailOutcome(id: string, status: 'stored' | 'email-failed'): Promise<void>;
  listUnread(limit: number): Promise<WatchdogAlertRecordDocument[]>;
  acknowledge(id: string, userId: string): Promise<WatchdogAlertRecordDocument | null>;
}

/** The minimal surface `AlertDispatcher` and `DigestScheduler` need from the mailer. */
export interface WatchdogAlertMailerPort {
  sendImmediateAlert(alert: WatchdogAlertSummary): Promise<boolean>;
  sendDigest(alerts: readonly WatchdogAlertSummary[]): Promise<boolean>;
  sendReport(report: NotifyReport): Promise<boolean>;
}

/** One watcher domain's last recorded event. `lastSeenAt: null` means the domain never reported. */
export interface WatchdogHeartbeatSummary {
  domain: string;
  lastSeenAt: string | null;
}

/** One row of the auto-action audit log, in the shape the admin dashboard lists. */
export interface WatchdogActionSummary {
  id: string;
  domain: string;
  actionType: string;
  description: string;
  dryRun: boolean;
  outcome: 'SIMULATED' | 'SUCCEEDED' | 'FAILED';
  createdAt: string;
  /** Who acted: the watchdog's own auto-action, fail2ban, or a host-level tool. */
  source: 'auto-action' | 'fail2ban' | 'host';
  /** What it acted on (e.g. the IP); null when the row has no target. */
  target: string | null;
}

/** Read-only view of events and actions for the admin dashboard — never written through here. */
export interface WatchdogDashboardReaderPort {
  listHeartbeats(): Promise<WatchdogHeartbeatSummary[]>;
  listActions(limit: number): Promise<WatchdogActionSummary[]>;
}
