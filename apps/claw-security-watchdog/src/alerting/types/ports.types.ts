import type {
  WatchdogAlertRecordDocument,
  WatchdogAlertRecordInput,
  WatchdogAlertSummary,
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
  claimForImmediateEmail(id: string): Promise<WatchdogAlertRecordDocument | null>;
  claimLowSeverityDigestBatch(
    digestBatchId: string,
    maxBatchSize?: number,
  ): Promise<WatchdogAlertRecordDocument[]>;
  markDigestSent(digestBatchId: string): Promise<void>;
  listUnread(limit: number): Promise<WatchdogAlertRecordDocument[]>;
  acknowledge(id: string, userId: string): Promise<WatchdogAlertRecordDocument | null>;
}

/** The minimal surface `AlertDispatcher` and `DigestScheduler` need from the mailer. */
export interface WatchdogAlertMailerPort {
  sendImmediateAlert(alert: WatchdogAlertSummary): Promise<boolean>;
  sendDigest(alerts: readonly WatchdogAlertSummary[]): Promise<boolean>;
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
}

/** Read-only view of events and actions for the admin dashboard — never written through here. */
export interface WatchdogDashboardReaderPort {
  listHeartbeats(): Promise<WatchdogHeartbeatSummary[]>;
  listActions(limit: number): Promise<WatchdogActionSummary[]>;
}
