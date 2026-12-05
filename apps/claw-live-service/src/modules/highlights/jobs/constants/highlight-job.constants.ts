import { HighlightAssetKind, HighlightJobStatus, type Prisma } from '../../../../generated/prisma';

/** Non-terminal jobs that count against a plan's concurrentJobs. A DELETING job is on its way out. */
export const HIGHLIGHT_ACTIVE_JOB_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.QUEUED,
  HighlightJobStatus.RUNNING,
  HighlightJobStatus.PAUSED_CREDITS,
  HighlightJobStatus.CANCELLING,
];

export const HIGHLIGHT_CANCELLABLE_JOB_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.QUEUED,
  HighlightJobStatus.RUNNING,
  HighlightJobStatus.PAUSED_CREDITS,
];

export const HIGHLIGHT_TERMINAL_JOB_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.CANCELLED,
  HighlightJobStatus.COMPLETED,
  HighlightJobStatus.COMPLETED_PARTIAL,
  HighlightJobStatus.FAILED,
];

/** Files kept for the clip retention days; they live on the clip volume and count as stored bytes. */
export const HIGHLIGHT_CLIP_ASSET_KINDS: readonly HighlightAssetKind[] = [
  HighlightAssetKind.CLIP_VIDEO,
  HighlightAssetKind.THUMBNAIL,
  HighlightAssetKind.CAPTIONS,
];

/** The source and what is derived from it: wiped after the job. They live on the work volume. */
export const HIGHLIGHT_WORK_ASSET_KINDS: readonly HighlightAssetKind[] = [
  HighlightAssetKind.SOURCE,
  HighlightAssetKind.AUDIO,
  HighlightAssetKind.FRAMES,
];

/** CORE is always allowed; a job may add categories of at most this many other packs. */
export const HIGHLIGHT_MAX_EXTRA_CATEGORY_PACKS = 2;

export const HIGHLIGHT_IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u;
export const HIGHLIGHT_STORED_TITLE_MAX_CHARS = 500;
export const HIGHLIGHT_CURSOR_MAX_CHARS = 200;
export const HIGHLIGHT_CURSOR_PATTERN = /^(\d{1,15})\.([A-Za-z0-9_-]{1,64})$/u;
/** `GET /highlights/jobs?search=`: the owner's job list search box. */
export const HIGHLIGHT_JOB_SEARCH_MAX_CHARS = 200;
export const HIGHLIGHT_RESEARCH_NOTE_LIMIT = 50;
export const HIGHLIGHT_RESEARCH_URL_MAX_CHARS = 2048;
export const HIGHLIGHT_ADMISSION_LOCK_PREFIX = 'highlight:admit:';
export const HIGHLIGHT_PROBE_TOKEN_MAX_CHARS = 8192;
export const HIGHLIGHT_ACCEPT_LANGUAGE_MAX_CHARS = 64;

/** Requests per minute per user on the routes that call other services. */
export const HIGHLIGHT_ESTIMATE_THROTTLE = { default: { limit: 20, ttl: 60_000 } };
export const HIGHLIGHT_CREATE_THROTTLE = { default: { limit: 10, ttl: 60_000 } };
/** `GET /highlights/jobs/:id/retry-draft`: per client and minute (it may sign a source token). */
export const HIGHLIGHT_RETRY_DRAFT_THROTTLE = { default: { limit: 20, ttl: 60_000 } };

export const HIGHLIGHT_JOB_SUMMARY_INCLUDE = {
  _count: { select: { clips: { where: { status: 'READY' } } } },
} satisfies Prisma.HighlightJobInclude;

export const HIGHLIGHT_JOB_DETAIL_INCLUDE = {
  ...HIGHLIGHT_JOB_SUMMARY_INCLUDE,
  models: { orderBy: { position: 'asc' } },
  // ADR-255: a pick that was replaced is shown as the model that really answered.
  pickReplacements: { orderBy: [{ position: 'asc' }, { sequence: 'asc' }] },
  stageRuns: true,
  researchNotes: { orderBy: { createdAt: 'asc' }, take: HIGHLIGHT_RESEARCH_NOTE_LIMIT },
} satisfies Prisma.HighlightJobInclude;

/** connector-service answers at most this many pairs a question. */
export const HIGHLIGHT_ELIGIBILITY_MAX_MODELS = 200;
/** `POST /highlights/models/eligibility`: per client and minute (a catalog takes a few requests). */
export const HIGHLIGHT_ELIGIBILITY_THROTTLE = { default: { limit: 30, ttl: 60_000 } };
