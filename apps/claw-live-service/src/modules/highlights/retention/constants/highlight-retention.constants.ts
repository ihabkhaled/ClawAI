import { HighlightClipStatus, HighlightPublicationStatus } from '../../../../generated/prisma';

/** Injection token of the volume root; specs point it at a temp directory. */
export const HIGHLIGHT_VOLUME_ROOT = Symbol('HIGHLIGHT_VOLUME_ROOT');

/** Injection token of the sweep lock: Redis in the API roles, in process in the highlight worker. */
export const HIGHLIGHT_SWEEP_LOCK = Symbol('HIGHLIGHT_SWEEP_LOCK');

export const HIGHLIGHT_SWEEP_INTERVAL_MS = 300_000;
export const HIGHLIGHT_SWEEP_LOCK_TTL_MS = 240_000;
export const HIGHLIGHT_ROW_SWEEP_LOCK_KEY = 'claw:highlight:sweep:rows';
export const HIGHLIGHT_WORK_SWEEP_LOCK_KEY = 'claw:highlight:sweep:work';

/** The most rows or jobs one step takes in one pass. */
export const HIGHLIGHT_SWEEP_BATCH = 100;
/** The most job directories one pass looks at, and the size of one database question about them. */
export const HIGHLIGHT_SWEEP_MAX_DIRECTORIES = 5000;
export const HIGHLIGHT_SWEEP_ID_CHUNK = 200;
/** A directory or a leftover partial file younger than this is never touched. */
export const HIGHLIGHT_ORPHAN_MIN_AGE_MS = 60 * 60_000;
/** A DELETING job nobody purged for this long, with a free lease, is purged by the row sweeper. */
export const HIGHLIGHT_STUCK_DELETE_MS = 15 * 60_000;
/** An upload that is queued or running keeps expired clip files at most this long. */
export const HIGHLIGHT_UPLOAD_PIN_MS = 72 * 60 * 60_000;
export const HIGHLIGHT_OAUTH_STATE_GRACE_MS = 60 * 60_000;
export const HIGHLIGHT_QUOTA_DAY_KEEP_MS = 7 * 24 * 60 * 60_000;

export const HIGHLIGHT_PINNING_PUBLICATION_STATUSES: readonly HighlightPublicationStatus[] = [
  HighlightPublicationStatus.QUEUED,
  HighlightPublicationStatus.WAITING_QUOTA,
  HighlightPublicationStatus.UPLOADING,
];

export const HIGHLIGHT_EXPIRABLE_CLIP_STATUSES: readonly HighlightClipStatus[] = [
  HighlightClipStatus.PENDING,
  HighlightClipStatus.RENDERING,
  HighlightClipStatus.READY,
  HighlightClipStatus.FAILED,
];

/** Account purge: jobs per round, and the most rounds before the event is retried. */
export const HIGHLIGHT_PURGE_BATCH = 50;
export const HIGHLIGHT_PURGE_MAX_ROUNDS = 200;

/** Partial files are looked for at most this deep under a job directory. */
export const HIGHLIGHT_PARTIAL_MAX_DEPTH = 3;
export const HIGHLIGHT_PARTIAL_MAX_ENTRIES = 5000;
export const HIGHLIGHT_PARTIAL_GENERATION_PATTERN = /^\d{1,10}/u;
