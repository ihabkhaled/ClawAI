/** Why a status read failed: try again, the feature is switched off, or the video no longer exists. */
export enum VideoProjectReadFailure {
  TEMPORARY = 'temporary',
  OFF = 'off',
  GONE = 'gone',
}

export enum VideoProjectStatus {
  AWAITING_START = 'awaitingStart',
  QUEUED = 'queued',
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

export enum VideoProjectStepKey {
  STORYBOARD = 'storyboard',
  PICTURES = 'pictures',
  VOICE = 'voice',
  MUSIC = 'music',
  SHOTS = 'shots',
  ASSEMBLE = 'assemble',
  CHECK = 'check',
}

export enum VideoProjectStepStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  DONE = 'done',
  FAILED = 'failed',
  SKIPPED = 'skipped',
}

export enum VideoProjectKind {
  FILMED = 'filmed',
  DRAWN = 'drawn',
}

export enum VideoProjectErrorCode {
  REFUSED = 'refused',
  VENDOR_FAILED = 'vendorFailed',
  NO_CREDIT = 'noCredit',
  TIMED_OUT = 'timedOut',
  ASSEMBLE_FAILED = 'assembleFailed',
  UNSAFE = 'unsafe',
  PLAN_LIMIT = 'planLimit',
  UNKNOWN = 'unknown',
}

/** Why a Start, Stop or Retry did not go through; the value is the locale key under `videoProject.actionFailures`. */
/** Why a video has no voice although one was asked for; `videoProject.notices.*`. */
export enum VideoProjectNotice {
  VOICE_NOT_IN_FREE_VIDEO = 'voiceNotInFreeVideo',
  VOICE_NOT_MADE = 'voiceNotMade',
}

export enum VideoProjectActionFailure {
  GENERIC = 'generic',
  QUOTE_EXPIRED = 'quoteExpired',
  NO_CREDIT = 'noCredit',
  ALREADY_RUNNING = 'alreadyRunning',
}
