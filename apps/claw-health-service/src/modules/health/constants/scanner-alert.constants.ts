import { type ScannerAlertTarget, type ScannerTrack } from '../types/scanner-alert.types';

/**
 * The virus-scanner alert (ADR-268). Rows are the `DEPENDENCY_PROBES` rows, so
 * the alert reads the same snapshot as the status page and the exporter.
 */
export const SCANNER_ALERT_TARGETS: readonly ScannerAlertTarget[] = [
  {
    row: 'clamav',
    onlyWhileUp: null,
    label: 'Upload virus scanner (file-service ClamAV)',
    effect: 'Uploads and file reading are refused until it is back. Nothing unscanned is accepted.',
    runbook: 'docs/11-runbooks/runbook-clamav-unreachable.md',
  },
  {
    row: 'highlight-clamav',
    onlyWhileUp: null,
    label: 'Video upload scanner (Highlight Studio ClamAV)',
    effect: 'Highlight Studio video uploads cannot be checked and are refused.',
    runbook: 'docs/11-runbooks/runbook-highlight-worker.md',
  },
  {
    row: 'highlight-clamav-signatures',
    onlyWhileUp: 'highlight-clamav',
    label: 'Video upload scanner signatures (older than 2 days)',
    effect: 'Videos are still scanned, but against old virus definitions.',
    runbook: 'docs/11-runbooks/runbook-highlight-worker.md',
  },
];

/** How often the cached health snapshot is read. */
export const SCANNER_ALERT_TICK_MS = 30_000;

/**
 * How long a scanner must be down before anyone is told. The daily signature
 * reload blip is one failed sample; the longest reload seen was about 7 minutes
 * (runbook-clamav-unreachable.md).
 */
export const SCANNER_ALERT_DOWN_AFTER_MS = 600_000;

/** How long it must stay up before the incident is over. Stops flapping from mailing in pairs. */
export const SCANNER_ALERT_RECOVERED_AFTER_MS = 600_000;

/** A longer hole between readings (not measured, service gone) forgets what was pending. */
export const SCANNER_ALERT_MAX_GAP_MS = 180_000;

/** At least this share of the readings since the first failure must be failures. */
export const SCANNER_ALERT_MIN_DOWN_PERCENT = 50;

/** A failed send is tried again after this long, at most this many times. */
export const SCANNER_ALERT_RETRY_MS = 300_000;
export const SCANNER_ALERT_MAX_ATTEMPTS = 24;

export const SCANNER_ALERT_EMPTY_TRACK: ScannerTrack = {
  downSinceMs: null,
  upSinceMs: null,
  lastReadingMs: null,
  readings: 0,
  downReadings: 0,
};

/** The shared incident record in Redis: `<prefix><row>` = `<phase>|<ISO start>`. */
export const SCANNER_ALERT_KEY_PREFIX = 'claw:health:scanner-alert:';
export const SCANNER_ALERT_PHASE_PENDING = 'pending';
export const SCANNER_ALERT_PHASE_SENT = 'sent';
export const SCANNER_ALERT_PHASE_SEPARATOR = '|';
/** What a stored start that is not a date reads as. */
export const SCANNER_ALERT_UNKNOWN_SINCE = 'unknown';
/** A claim that is never confirmed (crash mid-send) expires, so the alert is not lost. */
export const SCANNER_ALERT_PENDING_TTL_SECONDS = 300;
/** A confirmed incident is remembered this long; recovery deletes it sooner. */
export const SCANNER_ALERT_OPEN_TTL_SECONDS = 2_592_000;
export const SCANNER_ALERT_REDIS_TIMEOUT_MS = 2000;
