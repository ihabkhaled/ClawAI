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
