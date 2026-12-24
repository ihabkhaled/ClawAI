import { VideoFailureCode } from '../../../common/enums';

import { type PaygReleaseReason } from '@claw/shared-entitlements';

import { VideoAssetRole, VideoGenerationStatus } from '../../../generated/prisma';

export const MS_PER_SECOND = 1_000;
export const MS_PER_MINUTE = 60 * MS_PER_SECOND;

/** How often a running job asks the provider whether the clip is ready. */
export const VIDEO_POLL_INTERVAL_MS = 8_000;

/**
 * How long a job waits for the provider before it gives up. Veo and Grok Imagine
 * usually finish in one to four minutes; twelve is the ceiling past which the
 * user is better served by a stated failure than a spinner.
 */
export const VIDEO_MAX_WAIT_MS = 12 * 60 * 1_000;

/**
 * A row still running this long after its last write is an orphan of a dead
 * process. Longer than the wait budget so a healthy job is never mistaken for one.
 */
export const VIDEO_STALE_AFTER_MS = VIDEO_MAX_WAIT_MS + 5 * 60 * 1_000;

export const VIDEO_STALE_SWEEP_INTERVAL_MS = 60_000;

export const VIDEO_START_TIMEOUT_MS = 60_000;
export const VIDEO_POLL_TIMEOUT_MS = 30_000;
export const VIDEO_DOWNLOAD_TIMEOUT_MS = 180_000;
export const VIDEO_STORE_TIMEOUT_MS = 120_000;

/** invariant(math): slack kept between the end of a job and the moment the credit sweeper may reclaim its hold. */
export const VIDEO_HOLD_SAFETY_MS = 60_000;

/**
 * The largest clip stored (decoded bytes). file-service accepts 50 MB per file;
 * a 4 to 8 second 720p clip is a few MB, so this only stops a runaway response.
 */
export const VIDEO_MAX_BYTES = 40 * 1024 * 1024;

export const VIDEO_MIME_TYPE = 'video/mp4';
export const VIDEO_RESOLUTION = '720p';
/** The short side the service films at when nothing asks for another (matches the seeded default height). */
export const VIDEO_HEIGHT_PIXELS_DEFAULT = 720;

/** Gemini Omni answers the whole clip in one call, so the start call itself can take minutes. */
export const VIDEO_OMNI_REQUEST_TIMEOUT_MS = 480_000;

/** Marks an operation id as an Omni clip held in memory, so poll and download route to it. */
export const OMNI_OPERATION_PREFIX = 'omni:';

/** A finished Omni clip waits this long in memory for the poll and download that follow. */
export const VIDEO_OMNI_RESULT_TTL_MS = 600_000;

export const GEMINI_DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const XAI_DEFAULT_BASE_URL = 'https://api.x.ai/v1';

/** The payg meter is asked for a hold sized on the seconds, never on tokens. */
export const VIDEO_PAYG_PROMPT_TOKENS = 0;
export const VIDEO_PAYG_NOMINAL_OUTPUT_TOKENS = 1;

export const VIDEO_ACTIVE_STATUSES: readonly VideoGenerationStatus[] = [
  VideoGenerationStatus.QUEUED,
  VideoGenerationStatus.STARTING,
  VideoGenerationStatus.GENERATING,
  VideoGenerationStatus.FINALIZING,
];

/** A known video provider whose admin switch is off (OpenRouter video). */
export const VIDEO_PROVIDER_DISABLED_CODE = 'VIDEO_PROVIDER_DISABLED';

export const VIDEO_GENERATION_CANCELLED_CODE = 'VIDEO_GENERATION_CANCELLED';
export const VIDEO_GENERATION_CANCELLED_MESSAGE = 'Video generation was cancelled by the user';

export const VIDEO_CANCELLED_RELEASE_REASON: PaygReleaseReason = 'CANCELLED';
export const VIDEO_STORE_FAILED_RELEASE_REASON: PaygReleaseReason = 'CANCELLED';
export const VIDEO_STALE_RELEASE_REASON: PaygReleaseReason = 'CANCELLED';

/** How many `supersededById` hops a reader follows to find the chain head. */
export const VIDEO_CHAIN_MAX_HOPS = 4;

/** Credit refusals the meter can answer with, surfaced as their own failure. */
export const VIDEO_CREDIT_FAILURE_MESSAGE =
  'Video generation needs pay-as-you-go credit. Add credit or choose a shorter clip.';

/** Failures another provider cannot fix: the money is the user's, or the file is ours. */
export const NO_FALLBACK_CODES: readonly string[] = [
  VideoFailureCode.STORAGE_FAILED,
  VideoFailureCode.VIDEO_TOO_LARGE,
  VideoFailureCode.SOURCE_IMAGE_INVALID,
];

/** Every read of a generation carries its output clip. */
export const OUTPUT_ASSETS_INCLUDE = {
  assets: { where: { role: VideoAssetRole.OUTPUT }, orderBy: { createdAt: 'asc' as const } },
} as const;

/** Image-to-video: the source image formats both providers accept. */
export const VIDEO_SOURCE_IMAGE_MIME_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
];

/** Largest source image (decoded bytes) sent to a provider. */
export const VIDEO_SOURCE_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

/** The same limit as base64 text, so file-service's reply is bounded before it is decoded. */
export const VIDEO_SOURCE_IMAGE_MAX_BASE64_LENGTH =
  Math.ceil((VIDEO_SOURCE_IMAGE_MAX_BYTES * 4) / 3) + 4;

export const VIDEO_SOURCE_IMAGE_FETCH_TIMEOUT_MS = 30_000;

/** Refusals that name the MODEL, so a sibling Veo model may still accept the same request. */
export const VEO_MODEL_FALLBACK_CODES: readonly string[] = [
  VideoFailureCode.MODEL_UNAVAILABLE,
  VideoFailureCode.PROVIDER_REJECTED,
];

/**
 * Veo ids priced BELOW the Omni model (seed: Lite $0.05/s, Omni $0.10/s). A refused pick of one of
 * these never silently moves to Omni: the user would pay more than the clip they chose.
 */
export const VEO_MODELS_CHEAPER_THAN_OMNI: readonly string[] = [
  'veo-3.1-lite-generate-preview',
  'veo-3.1-lite',
];

/** The longest provider reason stored beside a generic rejection. */
export const VIDEO_REJECTION_REASON_MAX_CHARACTERS = 200;

/**
 * Video models with a seeded per-second row (routing seed v11). Official list
 * prices, Gemini API Standard tier at 720p (image-service's resolution), sources
 * ai.google.dev/gemini-api/docs/pricing and docs.x.ai/docs/models, 2026-10-31:
 * Veo 3.1 Lite $0.05/s, Veo 3.1 Fast $0.10/s, Veo 3.1 $0.40/s; grok-imagine-video
 * $0.05/s, grok-imagine-video-1.5 $0.08/s. The prices live ONLY in those rows.
 */
export const SEEDED_VIDEO_PRICE_KEYS: readonly string[] = [
  'veo-3.1-lite-generate-preview',
  'veo-3.1-fast-generate-preview',
  'veo-3.1-generate-preview',
  'gemini-omni-1.1-flash',
  'gemini-omni-1.2-flash',
  'grok-imagine-video',
  'grok-imagine-video-1.5',
  'grok-imagine-video-1.5-lite',
];

/** Retired model ids the vendor already reroutes, and the current model each is made and priced with. */
export const VIDEO_MODEL_RENAMES: ReadonlyMap<string, string> = new Map([
  ['gemini-omni-1.1-flash', 'gemini-omni-1.2-flash'],
]);

/** Dearest seeded Veo row: what an unseeded `veo-*` id is metered on. */
export const VEO_WORST_CASE_PRICE_KEY = 'veo-3.1-generate-preview';
