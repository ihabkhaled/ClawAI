/**
 * invariant(wire-format): operation id of a Google-side Omni job (`omni-job:<interaction id>`). It can be
 * read again after a restart, unlike `omni:<uuid>`, which names a file of the running process.
 */
export const OMNI_JOB_PREFIX = 'omni-job:';
// invariant(wire-format): Interactions statuses that mean the job is still running.
export const OMNI_PENDING_STATUSES: readonly string[] = ['in_progress', 'requires_continuation'];
// invariant(provider-limit): Gemini Omni clip length per call, https://aistudio.google.com/docs/omni.md
export const OMNI_MIN_SECONDS = 3;
// invariant(provider-limit): the longest single Omni clip; a longer video is several shots.
export const OMNI_MAX_SECONDS = 15;
// invariant(provider-limit): Omni takes at most this many pictures in one call (start picture plus references).
export const OMNI_MAX_REFERENCE_IMAGES = 6;
/** Omni films these two shapes only; a square video goes to Grok or is cropped in the worker. */
export const OMNI_ASPECT_RATIOS: readonly string[] = ['16:9', '9:16'];
/** Heights Omni 1.2 prices (360p, 720p, 1080p, 4K); 1080p and 4K are upscaled by Google. */
export const OMNI_HEIGHTS: readonly number[] = [360, 720, 1080, 2160];
/** The Omni size name for a height: the first step the height fits under. */
/** Bytes of an MP4 box header (size, then type). */
export const MP4_BOX_HEADER_BYTES = 8;

/** invariant(security): a header length over an hour is a corrupt file, not a clip. */
export const MP4_MAX_PLAUSIBLE_SECONDS = 3_600;

export const OMNI_RESOLUTION_STEPS: ReadonlyArray<{ upTo: number; value: string }> = [
  { upTo: 360, value: '360p' },
  { upTo: 720, value: '720p' },
  { upTo: 1080, value: '1080p' },
  { upTo: Number.POSITIVE_INFINITY, value: '4k' },
];
