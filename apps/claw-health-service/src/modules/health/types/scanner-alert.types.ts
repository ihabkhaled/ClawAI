import { type ScannerNotice } from '../enums/scanner-notice.enum';

/** One thing an administrator is alerted about. `row` is a `claw_service_up` service name. */
export interface ScannerAlertTarget {
  row: string;
  /** Measured only while this other row is up (stale signatures mean nothing while the scanner is down). */
  onlyWhileUp: string | null;
  label: string;
  effect: string;
  runbook: string;
}

/** What has been observed about one target. In memory only: a restart starts the clock again. */
export interface ScannerTrack {
  downSinceMs: number | null;
  upSinceMs: number | null;
  lastReadingMs: number | null;
  readings: number;
  downReadings: number;
}

/** A target's observation plus what has been delivered about it in this process. */
export interface ScannerAlertState {
  track: ScannerTrack;
  delivered: ScannerNotice | null;
  attempted: ScannerNotice | null;
  attempts: number;
  retryAtMs: number;
}

/** What the shared record holds for an open incident. */
export interface StoredIncident {
  /** False when Redis did not answer. */
  available: boolean;
  /** ISO start of the open incident, or null when none is open. */
  since: string | null;
}

export interface AlertMail {
  subject: string;
  text: string;
}

export interface ScannerNoticeInput {
  target: ScannerAlertTarget;
  notice: ScannerNotice;
  /** When the outage began, as observed by this process. Null for a recovery. */
  downSinceMs: number | null;
  /** When the current run of up readings began. Null while down. */
  upSinceMs: number | null;
  /** Whether this process itself sent the DOWN notice (used when Redis is unreachable). */
  sentDownHere: boolean;
  nowMs: number;
}
