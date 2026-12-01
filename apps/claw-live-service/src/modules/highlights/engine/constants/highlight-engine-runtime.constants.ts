import { HighlightJobStatus, HighlightStageStatus } from '../../../../generated/prisma';
import {
  HIGHLIGHT_HEARTBEAT_MS,
  HIGHLIGHT_LEASE_MS,
  HIGHLIGHT_RECONCILE_MS,
} from '../../contracts/constants/highlight-engine.constants';
import {
  HIGHLIGHT_DATA_ROOT,
  HIGHLIGHT_WORK_DIRECTORY,
} from '../../contracts/constants/highlight-storage.constants';
import type { HighlightEngineTimings } from '../types/highlight-engine.types';

/** Injection token of the engine's timers (specs shorten them). */
export const HIGHLIGHT_ENGINE_TIMINGS = Symbol('HIGHLIGHT_ENGINE_TIMINGS');
/** Injection token of the worker heartbeat file path (specs point it at a temp directory). */
export const HIGHLIGHT_HEARTBEAT_FILE_PATH = Symbol('HIGHLIGHT_HEARTBEAT_FILE_PATH');

/** The file the highlight-worker healthcheck reads; unhealthy when older than 60 s. */
export const HIGHLIGHT_HEARTBEAT_FILE = `${HIGHLIGHT_DATA_ROOT}/${HIGHLIGHT_WORK_DIRECTORY}/.heartbeat`;

export const HIGHLIGHT_DEFAULT_ENGINE_TIMINGS: HighlightEngineTimings = {
  leaseMs: HIGHLIGHT_LEASE_MS,
  heartbeatMs: HIGHLIGHT_HEARTBEAT_MS,
  reconcileMs: HIGHLIGHT_RECONCILE_MS,
  /** How long stage handlers may take to return after their signal aborted. */
  abortGraceMs: 15_000,
  /** Inside the worker's 30 s stop_grace_period; the leases are released after it. */
  shutdownGraceMs: 20_000,
};

/** A worker write is accepted in these states (a stale or finished job takes none). */
export const HIGHLIGHT_WRITABLE_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.RUNNING,
  HighlightJobStatus.CANCELLING,
  HighlightJobStatus.DELETING,
];
/**
 * The states in which a claim's lease is kept alive. A fresh claim is still QUEUED until the job
 * is activated, so the heartbeat accepts it; the fenced writer does not.
 */
export const HIGHLIGHT_LEASED_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.QUEUED,
  ...HIGHLIGHT_WRITABLE_STATUSES,
];
/** Jobs that run stages. They count against the policy's workerSlots. */
export const HIGHLIGHT_WORK_CLAIM_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.QUEUED,
  HighlightJobStatus.RUNNING,
];
/** Jobs being cancelled or removed. Claimed even when the feature is off or every slot is busy. */
export const HIGHLIGHT_CLEANUP_CLAIM_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.CANCELLING,
  HighlightJobStatus.DELETING,
];
/** Cancels and deletions this process handles at once, beside its work slots. */
export const HIGHLIGHT_CLEANUP_SLOTS = 2;

/** A stage in one of these states is not run again. FAILED counts only for an optional stage. */
export const HIGHLIGHT_PASSED_STAGE_STATUSES: readonly HighlightStageStatus[] = [
  HighlightStageStatus.SUCCEEDED,
  HighlightStageStatus.DEGRADED,
  HighlightStageStatus.SKIPPED,
];

/** `highlight_work_units.error_code` of a DONE unit that used a fallback. */
export const HIGHLIGHT_DEGRADED_UNIT_MARK = 'DEGRADED';

/** Network failures where the other end did not answer: the unit waits for it (ADR-250). */
export const HIGHLIGHT_OUTAGE_NETWORK_CODES: readonly string[] = [
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
];

/** A random 0..this share is added to every retry backoff. */
export const HIGHLIGHT_BACKOFF_JITTER_RATIO = 0.2;
/** Slack for comparing a failed share with a stage's maximum (0.1 * 30 is not exactly 3). */
export const HIGHLIGHT_RATIO_EPSILON = 1e-9;

/** Fenced transactions may persist thousands of transcript rows. */
export const HIGHLIGHT_TRANSACTION_MAX_WAIT_MS = 10_000;
export const HIGHLIGHT_TRANSACTION_TIMEOUT_MS = 30_000;

/** Used for a job that ends while the active policy cannot be read (the lead's default). */
export const HIGHLIGHT_FALLBACK_SOURCE_RETENTION_HOURS = 24;
