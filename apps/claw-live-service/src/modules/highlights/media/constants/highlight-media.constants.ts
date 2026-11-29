import { HighlightAssetKind, HighlightJobStatus } from '../../../../generated/prisma';

/** Nest token of the highlight volume root (HIGHLIGHT_DATA_ROOT; a spec gives a temp folder). */
export const HIGHLIGHT_MEDIA_ROOT = Symbol('HIGHLIGHT_MEDIA_ROOT');

export const HIGHLIGHT_DIRECTORY_MODE = 0o750;

/**
 * A "fixed" file or folder name inside a job directory: lower-case letters, digits and hyphens,
 * with at most one known extension. No separator, no dot run, so it can never leave the folder.
 */
export const HIGHLIGHT_FILE_NAME_PATTERN =
  /^[a-z0-9][a-z0-9-]{0,63}(?:\.(?:mkv|mp4|webm|mov|m4v|ts|flv|wav|jpg|json|ass|srt|vtt|txt))?$/u;
/** One segment of a stored relative path (the same, plus upper case, `_` and inner dots). */
export const HIGHLIGHT_PATH_SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/u;
export const HIGHLIGHT_RELATIVE_PATH_MAX_SEGMENTS = 6;
export const HIGHLIGHT_RELATIVE_PATH_MAX_CHARS = 512;

/** The asset kinds that live under clips/; every other kind lives under work/. */
export const HIGHLIGHT_CLIP_AREA_KINDS: ReadonlySet<HighlightAssetKind> = new Set([
  HighlightAssetKind.CLIP_VIDEO,
  HighlightAssetKind.THUMBNAIL,
  HighlightAssetKind.CAPTIONS,
]);
/** Removing all of these removes the whole work directory (unregistered files included). */
export const HIGHLIGHT_WORK_AREA_KINDS: readonly HighlightAssetKind[] = [
  HighlightAssetKind.SOURCE,
  HighlightAssetKind.AUDIO,
  HighlightAssetKind.FRAMES,
];

/** Jobs whose disk reservation still counts. An ended job holds only the files it has. */
export const HIGHLIGHT_RESERVING_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.QUEUED,
  HighlightJobStatus.RUNNING,
  HighlightJobStatus.PAUSED_CREDITS,
  HighlightJobStatus.CANCELLING,
  HighlightJobStatus.DELETING,
];
/** `pg_advisory_xact_lock` key text of the one global disk budget. */
export const HIGHLIGHT_DISK_LOCK_KEY = 'claw:highlight:disk';
export const HIGHLIGHT_DISK_TRANSACTION_TIMEOUT_MS = 15_000;

/** Disk estimate when a site reports neither sizes nor a bit rate (a high-rate 1080p stream). */
export const HIGHLIGHT_FALLBACK_BYTES_PER_SECOND = 1_030_000;
/** Safety margin on every size estimate, in percent. */
export const HIGHLIGHT_ESTIMATE_MARGIN_PERCENT = 120;
/** Audio, sheets and rendered clips of one job: about 4.3 GB for 3 hours. */
export const HIGHLIGHT_SCRATCH_BYTES_PER_SECOND = 400_000;
export const HIGHLIGHT_SCRATCH_MIN_BYTES = 1_073_741_824;

/** Bounds of the recursive size walk and the directory listing. */
export const HIGHLIGHT_WALK_MAX_ENTRIES = 20_000;
export const HIGHLIGHT_WALK_MAX_DEPTH = 4;
