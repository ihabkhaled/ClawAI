import {
  VideoProjectActionFailure,
  VideoProjectErrorCode,
  VideoProjectKind,
  VideoProjectNotice,
  VideoProjectReadFailure,
  VideoProjectStatus,
  VideoProjectStepKey,
  VideoProjectStepStatus,
} from '@/enums/video-project.enum';

export const VIDEO_PROJECT_I18N_ROOT = 'videoProject';

export const VIDEO_PROJECT_DOWNLOAD_FILENAME = 'video.mp4';

export const VIDEO_PROJECT_ACTIVE_STATUSES: ReadonlySet<VideoProjectStatus> = new Set([
  VideoProjectStatus.QUEUED,
  VideoProjectStatus.RUNNING,
]);

/** A retry cannot help while the cause is the user's credit or the request itself. */
export const VIDEO_PROJECT_NON_RETRYABLE_ERRORS: ReadonlySet<VideoProjectErrorCode> = new Set([
  VideoProjectErrorCode.NO_CREDIT,
  VideoProjectErrorCode.REFUSED,
  VideoProjectErrorCode.UNSAFE,
  VideoProjectErrorCode.PLAN_LIMIT,
]);

// invariant(unit): one hundred percent is the whole job
export const VIDEO_PROJECT_PERCENT_MAX = 100;

/** Unicode isolates: an amount keeps its own left-to-right order inside Arabic or Persian text. */
export const VIDEO_PROJECT_LTR_ISOLATE_OPEN = '\u2066';
export const VIDEO_PROJECT_ISOLATE_CLOSE = '\u2069';
export const VIDEO_PROJECT_SECONDS_PER_MINUTE = 60;

/** Routes of the signed-in video project API (image-service, through the edge), as in VIDEO-API.md section 1. */
export const VIDEO_PROJECT_API_PATHS = {
  one: (projectId: string): string => `/video-projects/${projectId}`,
  start: (projectId: string): string => `/video-projects/${projectId}/start`,
  stop: (projectId: string): string => `/video-projects/${projectId}/stop`,
  retry: (projectId: string): string => `/video-projects/${projectId}/retry`,
  retryShot: (projectId: string, shotId: string): string =>
    `/video-projects/${projectId}/shots/${shotId}/retry`,
  /** The finished video is a file-service file: the view names it by `videoFileId` (VIDEO-API.md). */
  videoFile: (fileId: string): string => `/api/v1/files/download/${fileId}`,
  captions: (projectId: string): string => `/api/v1/video-projects/${projectId}/captions`,
};

// invariant(math): browser poll pacing for the card; the server's own job timeouts are registry settings.
export const VIDEO_PROJECT_POLL_INTERVAL_MS = 3000;

// invariant(math): hard cap on polls per card (600 x 3 s = 30 minutes), so a card never polls forever.
export const VIDEO_PROJECT_MAX_POLLS = 600;

// invariant(math): retries of one failed status read before the card says the status is unknown.
export const VIDEO_PROJECT_READ_RETRIES = 2;

// invariant(math): a status read is fresh for this long, so two cards of one project share one request.
export const VIDEO_PROJECT_STALE_MS = 1000;

/** Words of the wire that name each of our enum values; every key is lower case letters only. */
export const VIDEO_PROJECT_WIRE_STATUS: Readonly<Record<string, VideoProjectStatus>> = {
  draft: VideoProjectStatus.AWAITING_START,
  awaitingstart: VideoProjectStatus.AWAITING_START,
  queued: VideoProjectStatus.QUEUED,
  running: VideoProjectStatus.RUNNING,
  completed: VideoProjectStatus.COMPLETED,
  failed: VideoProjectStatus.FAILED,
  stopped: VideoProjectStatus.CANCELLED,
  cancelled: VideoProjectStatus.CANCELLED,
  canceled: VideoProjectStatus.CANCELLED,
};

export const VIDEO_PROJECT_WIRE_STEP: Readonly<Record<string, VideoProjectStepKey>> = {
  storyboard: VideoProjectStepKey.STORYBOARD,
  pictures: VideoProjectStepKey.PICTURES,
  voice: VideoProjectStepKey.VOICE,
  music: VideoProjectStepKey.MUSIC,
  shots: VideoProjectStepKey.SHOTS,
  assemble: VideoProjectStepKey.ASSEMBLE,
  check: VideoProjectStepKey.CHECK,
};

export const VIDEO_PROJECT_WIRE_STEP_STATUS: Readonly<Record<string, VideoProjectStepStatus>> = {
  pending: VideoProjectStepStatus.PENDING,
  held: VideoProjectStepStatus.PENDING,
  running: VideoProjectStepStatus.RUNNING,
  done: VideoProjectStepStatus.DONE,
  stored: VideoProjectStepStatus.DONE,
  settled: VideoProjectStepStatus.DONE,
  completed: VideoProjectStepStatus.DONE,
  failed: VideoProjectStepStatus.FAILED,
  skipped: VideoProjectStepStatus.SKIPPED,
};

export const VIDEO_PROJECT_WIRE_KIND: Readonly<Record<string, VideoProjectKind>> = {
  filmed: VideoProjectKind.FILMED,
  drawn: VideoProjectKind.DRAWN,
  motion: VideoProjectKind.DRAWN,
};

export const VIDEO_PROJECT_WIRE_ERROR: Readonly<Record<string, VideoProjectErrorCode>> = {
  refused: VideoProjectErrorCode.REFUSED,
  vendorfailed: VideoProjectErrorCode.VENDOR_FAILED,
  nocredit: VideoProjectErrorCode.NO_CREDIT,
  timedout: VideoProjectErrorCode.TIMED_OUT,
  assemblefailed: VideoProjectErrorCode.ASSEMBLE_FAILED,
  unsafe: VideoProjectErrorCode.UNSAFE,
  planlimit: VideoProjectErrorCode.PLAN_LIMIT,
};

export const VIDEO_PROJECT_WIRE_NOTICE: Readonly<Record<string, VideoProjectNotice>> = {
  voicenotinfreevideo: VideoProjectNotice.VOICE_NOT_IN_FREE_VIDEO,
  voicenotmade: VideoProjectNotice.VOICE_NOT_MADE,
};

/** The `code` of a refused status read that will not fix itself by waiting. */
export const VIDEO_PROJECT_READ_FAILURE_BY_CODE: Readonly<Record<string, VideoProjectReadFailure>> =
  {
    VIDEO_PROJECTS_OFF: VideoProjectReadFailure.OFF,
    VIDEO_PROJECT_NOT_FOUND: VideoProjectReadFailure.GONE,
  };

// invariant(math): the poster is the frame a third of the way in; drawn videos open on a blank frame.
export const VIDEO_POSTER_POSITION_FRACTION = 1 / 3;

// invariant(math): JPEG quality of the poster picture, between 0 and 1.
export const VIDEO_POSTER_JPEG_QUALITY = 0.8;

/** The `code` of a failed write (VIDEO-API.md section 1) and the plain line the card shows for it. */
export const VIDEO_PROJECT_ACTION_FAILURE_BY_CODE: Readonly<
  Record<string, VideoProjectActionFailure>
> = {
  VIDEO_QUOTE_EXPIRED: VideoProjectActionFailure.QUOTE_EXPIRED,
  VIDEO_NO_CREDIT: VideoProjectActionFailure.NO_CREDIT,
  VIDEO_ALREADY_RUNNING: VideoProjectActionFailure.ALREADY_RUNNING,
};
