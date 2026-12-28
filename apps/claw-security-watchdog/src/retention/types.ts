/**
 * Shared contracts for the retention job. Nothing here talks to Mongo
 * directly — whoever lands the real `watchdog_events` / `watchdog_findings` /
 * `watchdog_actions` Mongoose schemas (scaffold / persistence work landing in
 * parallel) should implement `RetentionRepository` once per collection
 * against the real model and pass those implementations into
 * `runRetentionJob` (see `retention-job.ts`). Keeping the job itself free of
 * a Mongoose dependency is what makes it unit-testable with fakes.
 */

/** One of the Mongo collections this service retains data in. */
export type WatchdogCollection =
  | 'watchdog_events'
  | 'watchdog_findings'
  | 'watchdog_actions'
  | 'watchdog_alerts'
  | 'watchdog_alert_triage'
  | 'watchdog_triage_audit'
  | 'watchdog_alert_evidence';

/** Minimal shape the retention job needs from a persisted record. */
export interface RetainedRecord {
  id: string;
  occurredAt: Date;
  [key: string]: unknown;
}

/** What the retention job needs from each collection's real repository. */
export interface RetentionRepository {
  readonly collection: WatchdogCollection;
  /** Records with `occurredAt < cutoff`, oldest first, capped at `limit`. */
  findOlderThan(cutoff: Date, limit: number): Promise<RetainedRecord[]>;
  /** Deletes exactly these ids. Must not delete anything else. */
  deleteByIds(ids: string[]): Promise<void>;
}

/** Result of successfully archiving one batch, before any delete is attempted. */
export interface ArchiveResult {
  /** Opaque locator for the written archive (file path, object key, ...). */
  location: string;
  recordCount: number;
  /** sha256 of the archived payload, so a later audit can verify nothing was altered. */
  checksum: string;
}

/**
 * Pluggable "offsite immutable copy" sink.
 *
 * The contract is binary on purpose: `archiveBatch` either resolves with a
 * confirmed write (`recordCount` matches what was asked to archive) or it
 * rejects. There is no partial success. `runRetentionJob` never deletes a
 * batch unless this resolves for that exact batch first — see rule 73-style
 * reasoning in the ADR for this module: a scanner/sink that is unsure must
 * refuse, never guess.
 *
 * This is deliberately provider-agnostic: swap the implementation (local
 * filesystem, S3, GCS, Backblaze B2, rsync to a second host, ...) without
 * touching the retention job. See docs/08-runtime-devops for how production
 * should configure a real offsite target.
 */
export interface OffsiteArchiver {
  archiveBatch(collection: WatchdogCollection, records: RetainedRecord[]): Promise<ArchiveResult>;
}

export interface RetentionConfig {
  /** How old a record must be (in days) before it is eligible for archive + delete. Default 90. */
  retentionDays: number;
  /** Max records fetched/archived/deleted per batch. */
  batchSize: number;
  /** How often the scheduler runs a full pass, in ms. */
  intervalMs: number;
  /** Base path/bucket the default local-filesystem archiver writes under. */
  offsiteArchivePath: string;
}
