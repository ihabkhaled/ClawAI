import { HighlightErrorCode } from '@claw/shared-types';

import { ApiErrorCode } from '@/enums/api-error-code.enum';
import { HighlightErrorMessage } from '@/enums/highlight.enum';

/** Codes whose sentence another screen already owns: the plan's usage limit reads as chat says it. */
export const HIGHLIGHT_SHARED_ERROR_MESSAGE_KEYS: ReadonlyMap<string, string> = new Map<
  string,
  string
>([
  [HighlightErrorCode.HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED, 'chat.limits.planUsageBody'],
  // The same limit as auth's `may-start` names it, on a new job or a picked clip.
  [ApiErrorCode.PROVIDER_COST_BUDGET_EXCEEDED, 'chat.limits.planUsageBody'],
]);

/** Every stable server code to its translated message. Typed so a new code fails the typecheck. */
export const HIGHLIGHT_ERROR_MESSAGES: Readonly<Record<HighlightErrorCode, HighlightErrorMessage>> =
  {
    [HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED]: HighlightErrorMessage.FEATURE_DISABLED,
    [HighlightErrorCode.HIGHLIGHT_PLAN_NOT_ALLOWED]: HighlightErrorMessage.PLAN_NOT_ALLOWED,
    [HighlightErrorCode.HIGHLIGHT_POLICY_UNAVAILABLE]: HighlightErrorMessage.POLICY_UNAVAILABLE,
    [HighlightErrorCode.HIGHLIGHT_POLICY_INVALID]: HighlightErrorMessage.POLICY_UNAVAILABLE,
    [HighlightErrorCode.HIGHLIGHT_POLICY_CHANGED]: HighlightErrorMessage.POLICY_CHANGED,
    // The four model chain refusals have their own sentence (PLATFORM_MODEL_ERROR_MESSAGE_KEYS),
    // which is read first.
    [HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_STYLE_MISMATCH]:
      HighlightErrorMessage.SETTINGS_INVALID,
    [HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_UNKNOWN]: HighlightErrorMessage.SETTINGS_INVALID,
    [HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_NOT_VISION]: HighlightErrorMessage.SETTINGS_INVALID,
    [HighlightErrorCode.HIGHLIGHT_POLICY_CATALOG_UNAVAILABLE]:
      HighlightErrorMessage.POLICY_UNAVAILABLE,
    [HighlightErrorCode.HIGHLIGHT_NOT_FOUND]: HighlightErrorMessage.NOT_FOUND,
    [HighlightErrorCode.HIGHLIGHT_INVALID_STATE]: HighlightErrorMessage.INVALID_STATE,
    [HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID]: HighlightErrorMessage.SETTINGS_INVALID,
    [HighlightErrorCode.HIGHLIGHT_CAPACITY]: HighlightErrorMessage.CAPACITY,
    [HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE]: HighlightErrorMessage.BILLING_UNAVAILABLE,
    [HighlightErrorCode.HIGHLIGHT_CONCURRENCY_LIMIT]: HighlightErrorMessage.CONCURRENCY_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_DAILY_JOB_LIMIT]: HighlightErrorMessage.DAILY_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_DAILY_PROBE_LIMIT]: HighlightErrorMessage.DAILY_PROBE_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_DAILY_UPLOAD_LIMIT]: HighlightErrorMessage.DAILY_UPLOAD_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_UPLOAD_SPACE_LIMIT]: HighlightErrorMessage.UPLOAD_SPACE_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_MONTHLY_JOB_LIMIT]: HighlightErrorMessage.MONTHLY_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_STORAGE_LIMIT]: HighlightErrorMessage.STORAGE_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE]: HighlightErrorMessage.DISK_UNAVAILABLE,
    [HighlightErrorCode.HIGHLIGHT_IDEMPOTENCY_KEY_REQUIRED]: HighlightErrorMessage.REQUEST_CONFLICT,
    [HighlightErrorCode.HIGHLIGHT_IDEMPOTENCY_CONFLICT]: HighlightErrorMessage.REQUEST_CONFLICT,
    [HighlightErrorCode.HIGHLIGHT_PROBE_TOKEN_INVALID]: HighlightErrorMessage.SOURCE_CHECK_EXPIRED,
    [HighlightErrorCode.HIGHLIGHT_MODELS_INVALID]: HighlightErrorMessage.MODELS_INVALID,
    [HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED]: HighlightErrorMessage.MODEL_NOT_ALLOWED,
    [HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED]: HighlightErrorMessage.MODEL_NOT_ALLOWED,
    [HighlightErrorCode.HIGHLIGHT_MODEL_NOT_VISION]: HighlightErrorMessage.MODEL_NOT_VISION,
    [HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_LOW]: HighlightErrorMessage.APPROVAL_TOO_LOW,
    [HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_HIGH]: HighlightErrorMessage.APPROVAL_TOO_HIGH,
    [HighlightErrorCode.HIGHLIGHT_INSUFFICIENT_CREDIT]: HighlightErrorMessage.INSUFFICIENT_CREDIT,
    [HighlightErrorCode.HIGHLIGHT_DAILY_TOKENS_EXHAUSTED]:
      HighlightErrorMessage.DAILY_TOKENS_EXHAUSTED,
    // Shown with chat's usage-limit sentence (HIGHLIGHT_SHARED_ERROR_MESSAGE_KEYS), read first.
    [HighlightErrorCode.HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED]: HighlightErrorMessage.PLAN_NOT_ALLOWED,
    [HighlightErrorCode.HIGHLIGHT_FILE_SOURCE_DISABLED]: HighlightErrorMessage.FILE_SOURCE_DISABLED,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED]:
      HighlightErrorMessage.YOUTUBE_DOWNLOAD_DISABLED,
    [HighlightErrorCode.HIGHLIGHT_UPLOAD_CHUNK_INVALID]: HighlightErrorMessage.UPLOAD_FAILED,
    [HighlightErrorCode.HIGHLIGHT_UPLOAD_INCOMPLETE]: HighlightErrorMessage.UPLOAD_FAILED,
    [HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED]: HighlightErrorMessage.UPLOAD_INFECTED,
    [HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE]:
      HighlightErrorMessage.UPLOAD_SCAN_UNAVAILABLE,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_SCAN_LIMIT]: HighlightErrorMessage.SOURCE_SCAN_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED]: HighlightErrorMessage.SOURCE_UNSUPPORTED,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE]: HighlightErrorMessage.SOURCE_NOT_FINISHED,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_UPCOMING]: HighlightErrorMessage.SOURCE_NOT_FINISHED,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_STILL_PROCESSING]:
      HighlightErrorMessage.SOURCE_NOT_FINISHED,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND]: HighlightErrorMessage.SOURCE_NOT_FOUND,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED]: HighlightErrorMessage.SOURCE_PRIVATE,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_GEO_BLOCKED]: HighlightErrorMessage.SOURCE_BLOCKED,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED]: HighlightErrorMessage.SOURCE_BLOCKED,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED]: HighlightErrorMessage.SOURCE_BLOCKED,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_ENCRYPTED]: HighlightErrorMessage.SOURCE_PRIVATE,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO]: HighlightErrorMessage.SOURCE_UNSUPPORTED,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG]: HighlightErrorMessage.SOURCE_TOO_LONG,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE]: HighlightErrorMessage.SOURCE_TOO_LARGE,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_STALLED]: HighlightErrorMessage.SOURCE_UNREADABLE,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT]: HighlightErrorMessage.SOURCE_UNREADABLE,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE]: HighlightErrorMessage.SOURCE_UNREADABLE,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE]: HighlightErrorMessage.SOURCE_UNREADABLE,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_TOOL_UNAVAILABLE]: HighlightErrorMessage.SOURCE_UNREADABLE,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED]: HighlightErrorMessage.SOURCE_UNREADABLE,
    [HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED]: HighlightErrorMessage.SOURCE_EXPIRED,
    [HighlightErrorCode.HIGHLIGHT_ASSET_MISSING]: HighlightErrorMessage.SOURCE_EXPIRED,
    [HighlightErrorCode.HIGHLIGHT_STAGE_FAILED]: HighlightErrorMessage.STAGE_FAILED,
    [HighlightErrorCode.HIGHLIGHT_TOO_MANY_GAPS]: HighlightErrorMessage.TOO_MANY_GAPS,
    [HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM]: HighlightErrorMessage.MODEL_QUORUM,
    [HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE]: HighlightErrorMessage.MODEL_UNAVAILABLE,
    [HighlightErrorCode.HIGHLIGHT_MODEL_CHECK_UNAVAILABLE]: HighlightErrorMessage.MODEL_UNAVAILABLE,
    [HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID]: HighlightErrorMessage.MODEL_REPLY_INVALID,
    [HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF]: HighlightErrorMessage.MODEL_REPLY_CUT_OFF,
    [HighlightErrorCode.HIGHLIGHT_UNPAID_LIMIT_REACHED]: HighlightErrorMessage.UNPAID_LIMIT_REACHED,
    [HighlightErrorCode.HIGHLIGHT_TRANSCRIPTION_FAILED]: HighlightErrorMessage.TRANSCRIPTION_FAILED,
    [HighlightErrorCode.HIGHLIGHT_RENDER_FAILED]: HighlightErrorMessage.RENDER_FAILED,
    [HighlightErrorCode.HIGHLIGHT_NO_CLIPS]: HighlightErrorMessage.NO_CLIPS,
    [HighlightErrorCode.HIGHLIGHT_POISON]: HighlightErrorMessage.PROCESSING_FAILED,
    [HighlightErrorCode.HIGHLIGHT_JOB_TIMEOUT]: HighlightErrorMessage.JOB_TIMEOUT,
    [HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY]: HighlightErrorMessage.CLIP_NOT_READY,
    [HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED]: HighlightErrorMessage.RESULTS_EXPIRED,
    [HighlightErrorCode.HIGHLIGHT_CLIP_VERSION_CONFLICT]: HighlightErrorMessage.CLIP_CHANGED,
    [HighlightErrorCode.HIGHLIGHT_CLIP_TEXT_INVALID]: HighlightErrorMessage.CLIP_TEXT_INVALID,
    [HighlightErrorCode.HIGHLIGHT_CLIP_RANGE_INVALID]: HighlightErrorMessage.CLIP_RANGE_INVALID,
    [HighlightErrorCode.HIGHLIGHT_CLIP_EDIT_RUNNING]: HighlightErrorMessage.CLIP_EDIT_RUNNING,
    [HighlightErrorCode.HIGHLIGHT_CLIP_EDIT_LIMIT]: HighlightErrorMessage.CLIP_EDIT_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_MEDIA_TOKEN_INVALID]: HighlightErrorMessage.MEDIA_LINK_EXPIRED,
    [HighlightErrorCode.HIGHLIGHT_RIGHTS_REQUIRED]: HighlightErrorMessage.RIGHTS_REQUIRED,
    [HighlightErrorCode.HIGHLIGHT_RIGHTS_VERSION_STALE]: HighlightErrorMessage.RIGHTS_REQUIRED,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_NOT_CONFIGURED]:
      HighlightErrorMessage.YOUTUBE_UNAVAILABLE,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED]:
      HighlightErrorMessage.YOUTUBE_UNAVAILABLE,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_FORBIDDEN]:
      HighlightErrorMessage.YOUTUBE_SOURCE_FORBIDDEN,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED]:
      HighlightErrorMessage.YOUTUBE_SOURCE_NOT_OWNED,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED]:
      HighlightErrorMessage.YOUTUBE_OWNERSHIP_UNVERIFIED,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND]:
      HighlightErrorMessage.YOUTUBE_RECONNECT,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED]: HighlightErrorMessage.YOUTUBE_RECONNECT,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_OAUTH_STATE_INVALID]:
      HighlightErrorMessage.YOUTUBE_CONNECT_FAILED,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_OAUTH_DENIED]:
      HighlightErrorMessage.YOUTUBE_CONNECT_FAILED,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_SCOPE_MISSING]: HighlightErrorMessage.YOUTUBE_RECONNECT,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_NO_CHANNEL]: HighlightErrorMessage.YOUTUBE_NO_CHANNEL,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_CHANNEL_TAKEN]:
      HighlightErrorMessage.YOUTUBE_CHANNEL_TAKEN,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_DECLARATIONS_REQUIRED]:
      HighlightErrorMessage.YOUTUBE_DECLARATIONS,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_DUPLICATE_PUBLICATION]:
      HighlightErrorMessage.YOUTUBE_DUPLICATE,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_OUTCOME_UNKNOWN]:
      HighlightErrorMessage.YOUTUBE_OUTCOME_UNKNOWN,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_DAILY_LIMIT]: HighlightErrorMessage.YOUTUBE_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_QUOTA_EXHAUSTED]: HighlightErrorMessage.YOUTUBE_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_REJECTED]: HighlightErrorMessage.YOUTUBE_REJECTED,
    [HighlightErrorCode.HIGHLIGHT_YOUTUBE_FAILED]: HighlightErrorMessage.YOUTUBE_REJECTED,
    [HighlightErrorCode.HIGHLIGHT_SCHEDULE_GAP_TOO_LARGE]:
      HighlightErrorMessage.SCHEDULE_GAP_TOO_LARGE,
    [HighlightErrorCode.HIGHLIGHT_SCHEDULE_GAP_TOO_SMALL]:
      HighlightErrorMessage.SCHEDULE_GAP_TOO_SMALL,
    [HighlightErrorCode.HIGHLIGHT_SCHEDULE_IN_PAST]: HighlightErrorMessage.SCHEDULE_IN_PAST,
    [HighlightErrorCode.HIGHLIGHT_SCHEDULE_TOO_FAR]: HighlightErrorMessage.SCHEDULE_TOO_FAR,
    [HighlightErrorCode.HIGHLIGHT_SCHEDULE_NEEDS_PUBLIC]:
      HighlightErrorMessage.SCHEDULE_NEEDS_PUBLIC,
    [HighlightErrorCode.HIGHLIGHT_SCHEDULE_TIME_TAKEN]: HighlightErrorMessage.SCHEDULE_TIME_TAKEN,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_NOT_CONFIGURED]:
      HighlightErrorMessage.TIKTOK_NOT_CONFIGURED,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_DISABLED]: HighlightErrorMessage.TIKTOK_DISABLED,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_ACCOUNT_NOT_FOUND]: HighlightErrorMessage.TIKTOK_RECONNECT,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_REAUTH_REQUIRED]: HighlightErrorMessage.TIKTOK_RECONNECT,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_ACCOUNT_TAKEN]: HighlightErrorMessage.TIKTOK_ACCOUNT_TAKEN,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_ACCOUNT_LIMIT]: HighlightErrorMessage.TIKTOK_ACCOUNT_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_OAUTH_STATE_INVALID]:
      HighlightErrorMessage.TIKTOK_CONNECT_EXPIRED,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_OAUTH_DENIED]: HighlightErrorMessage.TIKTOK_DENIED,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_SCOPE_MISSING]: HighlightErrorMessage.TIKTOK_SCOPE_MISSING,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_UNAVAILABLE]: HighlightErrorMessage.TIKTOK_UNAVAILABLE,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_CANNOT_POST_NOW]:
      HighlightErrorMessage.TIKTOK_CANNOT_POST_NOW,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_PRIVACY_NOT_ALLOWED]:
      HighlightErrorMessage.TIKTOK_PRIVACY_NOT_ALLOWED,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_INTERACTION_NOT_ALLOWED]:
      HighlightErrorMessage.TIKTOK_INTERACTION_NOT_ALLOWED,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_DISCLOSURE_INVALID]:
      HighlightErrorMessage.TIKTOK_DISCLOSURE_INVALID,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_CONSENT_REQUIRED]:
      HighlightErrorMessage.TIKTOK_CONSENT_REQUIRED,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_CLIP_TOO_LONG]: HighlightErrorMessage.TIKTOK_CLIP_TOO_LONG,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_UNAUDITED_PRIVATE_ONLY]:
      HighlightErrorMessage.TIKTOK_PRIVATE_ONLY,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_DUPLICATE_POST]: HighlightErrorMessage.TIKTOK_DUPLICATE,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_PENDING_LIMIT]: HighlightErrorMessage.TIKTOK_PENDING_LIMIT,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_HOLD_EXPIRED]: HighlightErrorMessage.TIKTOK_HOLD_EXPIRED,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_OUTCOME_UNKNOWN]:
      HighlightErrorMessage.TIKTOK_OUTCOME_UNKNOWN,
    [HighlightErrorCode.HIGHLIGHT_TIKTOK_POST_FAILED]: HighlightErrorMessage.TIKTOK_POST_FAILED,
  };
