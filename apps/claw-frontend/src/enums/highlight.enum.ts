// Frontend-only Highlight Studio enums. Wire enums come from `@claw/shared-types`.

/** The dictionary sections keyed by a wire enum (`highlights.<section>.<VALUE>`). */
export enum HighlightEnumSection {
  CATEGORIES = 'categories',
  PACKS = 'packs',
  ASPECTS = 'aspects',
  VISIBILITY = 'visibility',
  STAGES = 'stages',
  STAGE_STATUS = 'stageStatus',
  JOB_STATUS = 'jobStatus',
  CLIP_STATUS = 'clipStatus',
  PUBLICATION_STATUS = 'publicationStatus',
  ACCOUNT_STATUS = 'accountStatus',
  FLAGS = 'flags',
  FRAMINGS = 'framings',
  TIKTOK_PRIVACY = 'tiktokPrivacy',
  TIKTOK_STATUS = 'tiktokStatus',
}

/** Where the video of a new job comes from (ADR-254). */
export enum HighlightSourceTab {
  LINK = 'LINK',
  FILE = 'FILE',
}

/** The steps of sending a video file, from choosing it to its check. */
/** Which of the channel's two lists the "my YouTube videos" picker shows. */
export enum HighlightOwnVideoFilter {
  VIDEOS = 'videos',
  LIVE = 'live',
}

export enum HighlightUploadPhase {
  IDLE = 'IDLE',
  /** The browser reads the file's own headers before anything is sent. */
  PREFLIGHT = 'PREFLIGHT',
  /** The server is making room for the file. */
  STARTING = 'STARTING',
  UPLOADING = 'UPLOADING',
  /** The user stopped the sending for now; the server keeps what it holds for a while. */
  PAUSED = 'PAUSED',
  /** The browser is offline; sending continues when the connection returns. */
  WAITING = 'WAITING',
  /** The page was reloaded: the upload waits for the user to continue it. */
  NEEDS_FILE = 'NEEDS_FILE',
  /** Every part is there; the server is checking the file. */
  CHECKING = 'CHECKING',
  READY = 'READY',
  FAILED = 'FAILED',
}

/** Why an upload stopped; the message is made from it where it is shown. */
export enum HighlightUploadProblemKind {
  /** A code the server answered (null: the connection dropped). */
  SERVER_CODE = 'SERVER_CODE',
  WRONG_TYPE = 'WRONG_TYPE',
  FILE_TOO_BIG = 'FILE_TOO_BIG',
  UNSUPPORTED = 'UNSUPPORTED',
  TOO_LONG = 'TOO_LONG',
  TOO_TALL = 'TOO_TALL',
  TOO_MANY_PIXELS = 'TOO_MANY_PIXELS',
  /** The file on the device can no longer be read (moved, deleted, changed). */
  FILE_GONE = 'FILE_GONE',
  /** The server dropped the upload (expired or removed). */
  SERVER_GONE = 'SERVER_GONE',
  /** A checked file waited too long for a job. */
  EXPIRED = 'EXPIRED',
  WRONG_FILE = 'WRONG_FILE',
  /** Another tab of this browser is sending an upload. */
  OTHER_TAB = 'OTHER_TAB',
}

/** What the wizard says about the video of a retried upload job (`highlights.retry.*`). */
export enum HighlightRetrySourceNote {
  KEPT_UPLOAD = 'keptUpload',
  FILE_GONE = 'fileGone',
}

export enum HighlightWizardStep {
  SOURCE = 'SOURCE',
  MODELS = 'MODELS',
  OUTPUT = 'OUTPUT',
  PUBLISH = 'PUBLISH',
}

export enum HighlightClipSort {
  RANK = 'RANK',
  TIME = 'TIME',
}

/** One answer to a YouTube declaration. Unanswered is `null`, never a default. */
export enum HighlightDeclarationAnswer {
  YES = 'YES',
  NO = 'NO',
}

/** Why automatic or manual upload cannot be offered right now. */
export enum HighlightPublishBlocker {
  SOURCE_IS_YOUTUBE = 'youtubeSource',
  NOT_CONFIGURED = 'youtubeNotConfigured',
  DISABLED = 'youtubeDisabled',
  NO_ACCOUNT = 'needsAccount',
  NO_RIGHTS = 'needsRights',
  NO_DECLARATIONS = 'needsDeclarations',
}

/** Whether an upload made by hand is public at once or at a set time. */
export enum HighlightPublishTiming {
  NOW = 'NOW',
  SCHEDULE = 'SCHEDULE',
}

/** What the schedule form refuses before the server is asked. */
export enum HighlightScheduleProblem {
  NO_START = 'NO_START',
  GAP_INVALID = 'GAP_INVALID',
  GAP_TOO_LARGE = 'GAP_TOO_LARGE',
  GAP_TOO_SMALL = 'GAP_TOO_SMALL',
  NO_TIME = 'NO_TIME',
  IN_PAST = 'IN_PAST',
  TOO_FAR = 'TOO_FAR',
  /** TikTok only: the first video is too long after now or the last waiting post. */
  FIRST_TOO_LATE = 'FIRST_TOO_LATE',
}

/** Why the TikTok post form cannot be sent yet. The value names its sentence. */
export enum HighlightTiktokBlocker {
  NO_ACCOUNT = 'needsAccount',
  NO_CLIPS = 'noClips',
  NEEDS_PRIVACY = 'needsPrivacy',
  NEEDS_DISCLOSURE = 'disclosureRequired',
  NEEDS_RIGHTS = 'needsRights',
  NEEDS_CONSENT = 'needsConsent',
}

export enum HighlightOauthCallbackState {
  WORKING = 'WORKING',
  CONNECTED = 'CONNECTED',
  DENIED = 'DENIED',
  INVALID = 'INVALID',
  FAILED = 'FAILED',
}

/** The translated messages stable error codes collapse into (`highlights.errors.*`). */
export enum HighlightErrorMessage {
  FEATURE_DISABLED = 'featureDisabled',
  PLAN_NOT_ALLOWED = 'planNotAllowed',
  POLICY_UNAVAILABLE = 'policyUnavailable',
  POLICY_CHANGED = 'policyChanged',
  NOT_FOUND = 'notFound',
  INVALID_STATE = 'invalidState',
  SETTINGS_INVALID = 'settingsInvalid',
  CAPACITY = 'capacity',
  BILLING_UNAVAILABLE = 'billingUnavailable',
  CONCURRENCY_LIMIT = 'concurrencyLimit',
  DAILY_LIMIT = 'dailyLimit',
  DAILY_PROBE_LIMIT = 'dailyProbeLimit',
  MONTHLY_LIMIT = 'monthlyLimit',
  STORAGE_LIMIT = 'storageLimit',
  REQUEST_CONFLICT = 'requestConflict',
  SOURCE_CHECK_EXPIRED = 'sourceCheckExpired',
  MODELS_INVALID = 'modelsInvalid',
  MODEL_NOT_ALLOWED = 'modelNotAllowed',
  MODEL_NOT_VISION = 'modelNotVision',
  APPROVAL_TOO_LOW = 'approvalTooLow',
  APPROVAL_TOO_HIGH = 'approvalTooHigh',
  INSUFFICIENT_CREDIT = 'insufficientCredit',
  DAILY_TOKENS_EXHAUSTED = 'dailyTokensExhausted',
  SOURCE_UNSUPPORTED = 'sourceUnsupported',
  SOURCE_NOT_FINISHED = 'sourceNotFinished',
  SOURCE_NOT_FOUND = 'sourceNotFound',
  SOURCE_PRIVATE = 'sourcePrivate',
  SOURCE_BLOCKED = 'sourceBlocked',
  SOURCE_TOO_LONG = 'sourceTooLong',
  SOURCE_TOO_LARGE = 'sourceTooLarge',
  SOURCE_UNREADABLE = 'sourceUnreadable',
  /** No answer came back from the link check: nothing is known about the link. */
  CHECK_NOT_FINISHED = 'checkNotFinished',
  SOURCE_EXPIRED = 'sourceExpired',
  PROCESSING_FAILED = 'processingFailed',
  AI_FAILED = 'aiFailed',
  MODEL_QUORUM = 'modelQuorum',
  MODEL_UNAVAILABLE = 'modelUnavailable',
  MODEL_REPLY_INVALID = 'modelReplyInvalid',
  MODEL_REPLY_CUT_OFF = 'modelReplyCutOff',
  UNPAID_LIMIT_REACHED = 'unpaidLimitReached',
  TRANSCRIPTION_FAILED = 'transcriptionFailed',
  RENDER_FAILED = 'renderFailed',
  TOO_MANY_GAPS = 'tooManyGaps',
  STAGE_FAILED = 'stageFailed',
  JOB_TIMEOUT = 'jobTimeout',
  DISK_UNAVAILABLE = 'diskUnavailable',
  NO_CLIPS = 'noClips',
  CLIP_NOT_READY = 'clipNotReady',
  RESULTS_EXPIRED = 'resultsExpired',
  CLIP_CHANGED = 'clipChanged',
  CLIP_TEXT_INVALID = 'clipTextInvalid',
  CLIP_RANGE_INVALID = 'clipRangeInvalid',
  CLIP_EDIT_RUNNING = 'clipEditRunning',
  CLIP_EDIT_LIMIT = 'clipEditLimit',
  MEDIA_LINK_EXPIRED = 'mediaLinkExpired',
  RIGHTS_REQUIRED = 'rightsRequired',
  YOUTUBE_UNAVAILABLE = 'youtubeUnavailable',
  YOUTUBE_SOURCE_FORBIDDEN = 'youtubeSourceForbidden',
  YOUTUBE_SOURCE_NOT_OWNED = 'youtubeSourceNotOwned',
  YOUTUBE_OWNERSHIP_UNVERIFIED = 'youtubeOwnershipUnverified',
  YOUTUBE_RECONNECT = 'youtubeReconnect',
  YOUTUBE_CONNECT_FAILED = 'youtubeConnectFailed',
  YOUTUBE_NO_CHANNEL = 'youtubeNoChannel',
  YOUTUBE_CHANNEL_TAKEN = 'youtubeChannelTaken',
  YOUTUBE_DECLARATIONS = 'youtubeDeclarations',
  YOUTUBE_DUPLICATE = 'youtubeDuplicate',
  YOUTUBE_OUTCOME_UNKNOWN = 'youtubeOutcomeUnknown',
  YOUTUBE_LIMIT = 'youtubeLimit',
  YOUTUBE_REJECTED = 'youtubeRejected',
  SCHEDULE_GAP_TOO_LARGE = 'scheduleGapTooLarge',
  SCHEDULE_GAP_TOO_SMALL = 'scheduleGapTooSmall',
  SCHEDULE_IN_PAST = 'scheduleInPast',
  SCHEDULE_TOO_FAR = 'scheduleTooFar',
  SCHEDULE_NEEDS_PUBLIC = 'scheduleNeedsPublic',
  SCHEDULE_TIME_TAKEN = 'scheduleTimeTaken',
  TIKTOK_NOT_CONFIGURED = 'tiktokNotConfigured',
  TIKTOK_DISABLED = 'tiktokDisabled',
  TIKTOK_RECONNECT = 'tiktokReconnect',
  TIKTOK_ACCOUNT_TAKEN = 'tiktokAccountTaken',
  TIKTOK_ACCOUNT_LIMIT = 'tiktokAccountLimit',
  TIKTOK_CONNECT_EXPIRED = 'tiktokConnectExpired',
  TIKTOK_DENIED = 'tiktokDenied',
  TIKTOK_SCOPE_MISSING = 'tiktokScopeMissing',
  TIKTOK_UNAVAILABLE = 'tiktokUnavailable',
  TIKTOK_CANNOT_POST_NOW = 'tiktokCannotPostNow',
  TIKTOK_PRIVACY_NOT_ALLOWED = 'tiktokPrivacyNotAllowed',
  TIKTOK_INTERACTION_NOT_ALLOWED = 'tiktokInteractionNotAllowed',
  TIKTOK_DISCLOSURE_INVALID = 'tiktokDisclosureInvalid',
  TIKTOK_CONSENT_REQUIRED = 'tiktokConsentRequired',
  TIKTOK_CLIP_TOO_LONG = 'tiktokClipTooLong',
  TIKTOK_PRIVATE_ONLY = 'tiktokPrivateOnly',
  TIKTOK_DUPLICATE = 'tiktokDuplicate',
  TIKTOK_PENDING_LIMIT = 'tiktokPendingLimit',
  TIKTOK_HOLD_EXPIRED = 'tiktokHoldExpired',
  TIKTOK_OUTCOME_UNKNOWN = 'tiktokOutcomeUnknown',
  TIKTOK_POST_FAILED = 'tiktokPostFailed',
  FILE_SOURCE_DISABLED = 'fileSourceDisabled',
  YOUTUBE_DOWNLOAD_DISABLED = 'youtubeDownloadDisabled',
  DAILY_UPLOAD_LIMIT = 'dailyUploadLimit',
  UPLOAD_SPACE_LIMIT = 'uploadSpaceLimit',
  UPLOAD_FAILED = 'uploadFailed',
  UPLOAD_INFECTED = 'uploadInfected',
  SOURCE_SCAN_LIMIT = 'sourceScanLimit',
  UPLOAD_SCAN_UNAVAILABLE = 'uploadScanUnavailable',
  UNKNOWN = 'unknown',
}

/** How the admin policy editor reads and writes one number. */
export enum HighlightPolicyFieldKind {
  INTEGER = 'INTEGER',
  /** Blank means no limit (stored as null). */
  OPTIONAL_INTEGER = 'OPTIONAL_INTEGER',
  /** Typed in dollars, stored as integer micro-USD. */
  MONEY = 'MONEY',
  /** Typed in whole MiB, stored in bytes. */
  MEBIBYTES = 'MEBIBYTES',
  /** Typed in whole GiB, stored in bytes. */
  GIBIBYTES = 'GIBIBYTES',
}

export enum HighlightPolicySwitch {
  FEATURE_ENABLED = 'featureEnabled',
  KILL_SWITCH = 'killSwitch',
  UPLOADS_ENABLED = 'uploadsEnabled',
  /** Added after version 1: absent in a stored policy means on. */
  WORD_TIMING = 'wordTimingEnabled',
  /** Added after version 1 (ADR-254): absent in a stored policy means on. */
  FILE_SOURCE = 'fileSourceEnabled',
  /** Added after version 1 (ADR-237 note): absent in a stored policy means OFF, unlike the others. */
  YOUTUBE_DOWNLOAD_SCOPE = 'youtubeDownloadScopeEnabled',
  /** Added after version 1 (ADR-272): absent in a stored policy means ON. Off stops YouTube video downloads. */
  YOUTUBE_DOWNLOAD = 'youtubeDownloadEnabled',
}

export enum HighlightPolicyChain {
  VISION = 'vision',
  TEXT = 'text',
  /** Optional: models that hear the whole video. Absent = file-service's own ranking. */
  SPEECH = 'speech',
  /** Optional: models that re-hear a clip for its captions. */
  SPEECH_CLIP = 'speechClip',
}

/** Where a job's wallet charge is written: a history row or the job page. */
export enum HighlightWalletScope {
  LIST = 'LIST',
  JOB = 'JOB',
}
