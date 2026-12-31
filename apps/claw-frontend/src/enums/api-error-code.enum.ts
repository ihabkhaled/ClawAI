// Mirrors the `code` field on backend `BusinessException` payloads so the
// frontend can map machine-readable error codes to UX (e.g. plan upgrade CTA
// for PLAN_FEATURE_DISABLED, permission CTA for INSUFFICIENT_PERMISSIONS).
// Keep in lock-step with apps/claw-*-service/src/common/errors/*.exception.ts.
export enum ApiErrorCode {
  PLAN_FEATURE_DISABLED = 'PLAN_FEATURE_DISABLED',
  PLAN_TRIAL_EXPIRED = 'PLAN_TRIAL_EXPIRED',
  // Admin trial actions (ADR-140).
  PLAN_TRIAL_NOT_FOUND = 'PLAN_TRIAL_NOT_FOUND',
  PLAN_TRIAL_SUPERSEDED = 'PLAN_TRIAL_SUPERSEDED',
  PLAN_TRIAL_LENGTH_MISSING = 'PLAN_TRIAL_LENGTH_MISSING',
  PLAN_GRANT_DURATION_INVALID = 'PLAN_GRANT_DURATION_INVALID',
  PLAN_GRANT_REASON_REQUIRED = 'PLAN_GRANT_REASON_REQUIRED',
  MESSAGE_NOT_EDITABLE = 'MESSAGE_NOT_EDITABLE',
  MESSAGE_EDIT_UNCHANGED = 'MESSAGE_EDIT_UNCHANGED',
  QUOTA_DAILY_EXCEEDED = 'QUOTA_DAILY_EXCEEDED',
  QUOTA_WEEKLY_EXCEEDED = 'QUOTA_WEEKLY_EXCEEDED',
  QUOTA_MONTHLY_EXCEEDED = 'QUOTA_MONTHLY_EXCEEDED',
  // The plan's monthly usage limit on real provider cost. The copy never names a cost or an amount.
  PROVIDER_COST_BUDGET_EXCEEDED = 'PROVIDER_COST_BUDGET_EXCEEDED',
  PLAN_DAILY_CHAT_LIMIT_EXCEEDED = 'PLAN_DAILY_CHAT_LIMIT_EXCEEDED',
  PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED = 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
  PLAN_WORKSPACE_CONNECTION_LIMIT_EXCEEDED = 'PLAN_WORKSPACE_CONNECTION_LIMIT_EXCEEDED',
  PLAN_CONTEXT_PACK_LIMIT_EXCEEDED = 'PLAN_CONTEXT_PACK_LIMIT_EXCEEDED',
  PLAN_MEMORY_ITEM_LIMIT_EXCEEDED = 'PLAN_MEMORY_ITEM_LIMIT_EXCEEDED',
  INSUFFICIENT_PERMISSIONS = 'INSUFFICIENT_PERMISSIONS',
  // Pay-as-you-go connector credit. Four codes rather than one because the
  // remedy differs: the first two are the user's wallet, the last two are ours.
  // Collapsing them would sell a top-up to somebody whose balance was fine.
  PAYG_CREDIT_EXHAUSTED = 'PAYG_CREDIT_EXHAUSTED',
  PAYG_PROMPT_TOO_EXPENSIVE = 'PAYG_PROMPT_TOO_EXPENSIVE',
  PLAN_CALL_LIMIT_EXCEEDED = 'PLAN_CALL_LIMIT_EXCEEDED',
  PAYG_MODEL_UNPRICED = 'PAYG_MODEL_UNPRICED',
  PAYG_PRICING_UNAVAILABLE = 'PAYG_PRICING_UNAVAILABLE',
  // The plan's monthly free requests on credit models are spent (ADR-142 update).
  PAYG_FREE_ALLOWANCE_EXHAUSTED = 'PAYG_FREE_ALLOWANCE_EXHAUSTED',
  // The free plan does not cover this model: it costs more than the plan's price limit (ADR-162).
  PAYG_MODEL_NOT_IN_FREE_ALLOWANCE = 'PAYG_MODEL_NOT_IN_FREE_ALLOWANCE',
  CREDIT_PACKAGE_NOT_FOUND = 'CREDIT_PACKAGE_NOT_FOUND',
  CREDIT_PACKAGE_INACTIVE = 'CREDIT_PACKAGE_INACTIVE',
  CREDIT_ADJUSTMENT_REASON_REQUIRED = 'CREDIT_ADJUSTMENT_REASON_REQUIRED',
  // The super-administrator invariant. Three codes, not one: "you may never do
  // this" and "you may, but not to yourself" need different copy, and the second
  // is what stops the super administrator filing a bug about their own row.
  // See rules/35-super-administrator-and-privilege-boundaries.md.
  SUPER_ADMIN_IMMUTABLE = 'SUPER_ADMIN_IMMUTABLE',
  SUPER_ADMIN_SELF_LOCKED = 'SUPER_ADMIN_SELF_LOCKED',
  SUPER_ADMIN_REQUIRED = 'SUPER_ADMIN_REQUIRED',
  // Sign-in refusals. INVALID_CREDENTIALS deliberately covers BOTH an unknown
  // address and a wrong password — the backend refuses to distinguish them so
  // nobody can use the login form to discover which addresses have accounts
  // (ADR-096). The other two are only ever returned AFTER the password has
  // verified, which is what makes naming them safe.
  INVALID_CREDENTIALS = 'INVALID_CREDENTIALS',
  EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED',
  ACCOUNT_SUSPENDED = 'ACCOUNT_SUSPENDED',
  // An administrator banned the account (ADR-200). Only returned after the password verified
  // or on a refresh token the caller already holds; carries bannedUntil / banPermanent.
  ACCOUNT_BANNED = 'ACCOUNT_BANNED',
  // Admin user-management refusals (ADR-200).
  CANNOT_BAN_SELF = 'CANNOT_BAN_SELF',
  USER_NOT_BANNED = 'USER_NOT_BANNED',
  CANNOT_SET_OWN_PASSWORD = 'CANNOT_SET_OWN_PASSWORD',
  INVALID_CURRENT_PASSWORD = 'INVALID_CURRENT_PASSWORD',
  SAME_PASSWORD_ERROR = 'SAME_PASSWORD_ERROR',
  // Sign-up refusals (auth-service POST /auth/register). DUPLICATE_ENTITY for a
  // taken address is the one enumeration surface ADR-096 deliberately keeps.
  // VALIDATION_FAILED carries a per-field `errors` map of RegisterValidationIssue
  // codes; RATE_LIMITED is the throttler's 429; SIGNUP_PLAN_ASSIGNMENT_FAILED is
  // a 503 after which the half-made account was already removed.
  DUPLICATE_ENTITY = 'DUPLICATE_ENTITY',
  WEAK_PASSWORD = 'WEAK_PASSWORD',
  VALIDATION_FAILED = 'VALIDATION_FAILED',
  RATE_LIMITED = 'RATE_LIMITED',
  SIGNUP_PLAN_ASSIGNMENT_FAILED = 'SIGNUP_PLAN_ASSIGNMENT_FAILED',
  // Anti-abuse refusals (security incident 2026-11-27). BOT_CHECK_REQUIRED is a
  // 428 (a check is missing: sign-up always needs proof of work, sign-in only
  // after repeated failures); BOT_CHECK_FAILED is a 403 (a check was wrong,
  // expired, reused or scored too low). The two email codes are 400s pinned to
  // the `email` field; SIGNUP_TEMPORARILY_LIMITED is the platform-wide sign-up
  // velocity 429 and carries Retry-After.
  BOT_CHECK_REQUIRED = 'BOT_CHECK_REQUIRED',
  BOT_CHECK_FAILED = 'BOT_CHECK_FAILED',
  DISPOSABLE_EMAIL = 'DISPOSABLE_EMAIL',
  EMAIL_DOMAIN_UNDELIVERABLE = 'EMAIL_DOMAIN_UNDELIVERABLE',
  SIGNUP_TEMPORARILY_LIMITED = 'SIGNUP_TEMPORARILY_LIMITED',
  // 403 on sign-up (ADR-233): refused with no reason and no retry hint. The client must not add one.
  SIGNUP_UNAVAILABLE = 'SIGNUP_UNAVAILABLE',
  // The generic 404 every service's BusinessException uses for a missing row;
  // read aloud names it because the reply can be deleted while the player is open.
  ENTITY_NOT_FOUND = 'ENTITY_NOT_FOUND',
  // Roles (ADR-240/ADR-242).
  ROLE_NOT_ASSIGNABLE = 'ROLE_NOT_ASSIGNABLE',
  ROLE_HAS_USERS = 'ROLE_HAS_USERS',
  ROLE_SLUG_TAKEN = 'ROLE_SLUG_TAKEN',
  ROLE_SYSTEM_PROTECTED = 'ROLE_SYSTEM_PROTECTED',
  ROLE_ADMIN_LOCKOUT = 'ROLE_ADMIN_LOCKOUT',
  // Product-feature access (ADR-242).
  FEATURE_NOT_PERMITTED = 'FEATURE_NOT_PERMITTED',
  FEATURE_NOT_IN_PLAN = 'FEATURE_NOT_IN_PLAN',
  FEATURE_PLATFORM_CLOSED = 'FEATURE_PLATFORM_CLOSED',
  FEATURE_ACCESS_UNAVAILABLE = 'FEATURE_ACCESS_UNAVAILABLE',
  LOCAL_ONLY_CLOUD_MODEL_BLOCKED = 'LOCAL_ONLY_CLOUD_MODEL_BLOCKED',
  PRIVACY_FIRST_NO_LOCAL_MODEL = 'PRIVACY_FIRST_NO_LOCAL_MODEL',
  LIVE_SESSION_LIMIT = 'LIVE_SESSION_LIMIT',
  // Read aloud (text-to-speech, multimodal batch 9). Three codes because the
  // remedy differs: nothing to read is the reply, no voice is the admin's
  // setup, and a failed synthesis is the provider, worth a retry.
  TTS_NOTHING_TO_READ = 'TTS_NOTHING_TO_READ',
  TTS_UNAVAILABLE = 'TTS_UNAVAILABLE',
  TTS_FAILED = 'TTS_FAILED',
  // A read-aloud start while the job the owner just stopped still winds down (409).
  TTS_CANCEL_PENDING = 'TTS_CANCEL_PENDING',
  // file-service: the virus scanner (ClamAV) could not be reached within 90 s,
  // usually because it is restarting. The upload failed closed; retrying in a
  // minute works. 503, never a verdict on the file.
  ANTIVIRUS_UNAVAILABLE = 'ANTIVIRUS_UNAVAILABLE',
  // file-service: an upload that failed the security checks (422: virus found, type does not match
  // its content, unsafe name) or a MIME type that is not accepted (400).
  FILE_SECURITY_CHECK_FAILED = 'FILE_SECURITY_CHECK_FAILED',
  INVALID_MIME_TYPE = 'INVALID_MIME_TYPE',
  // file-service chunked upload: a chunk took the staged bytes over the declared size (413), and a user
  // already holding the maximum of open upload sessions (429).
  CHUNKED_UPLOAD_EXCEEDS_DECLARED_SIZE = 'CHUNKED_UPLOAD_EXCEEDS_DECLARED_SIZE',
  CHUNKED_UPLOAD_TOO_MANY_SESSIONS = 'CHUNKED_UPLOAD_TOO_MANY_SESSIONS',
  // image-service: a drawn inpainting mask is not a valid PNG, has no alpha, or
  // does not match the image size (422); or the routed model cannot take a mask (422).
  IMAGE_MASK_INVALID = 'IMAGE_MASK_INVALID',
  IMAGE_MASK_NOT_SUPPORTED = 'IMAGE_MASK_NOT_SUPPORTED',
  IMAGE_TOO_MANY_REFERENCES = 'IMAGE_TOO_MANY_REFERENCES',
  IMAGE_GENERATION_DISABLED = 'IMAGE_GENERATION_DISABLED',
  CONTENT_NOT_ALLOWED = 'CONTENT_NOT_ALLOWED',
  CONTENT_CHECK_UNAVAILABLE = 'CONTENT_CHECK_UNAVAILABLE',
  // chat-service: a send named a file that is missing or somebody else's.
  ATTACHMENT_NOT_FOUND = 'ATTACHMENT_NOT_FOUND',
  QUOTE_SOURCE_NOT_FOUND = 'QUOTE_SOURCE_NOT_FOUND',
  PROMPT_LIBRARY_FULL = 'PROMPT_LIBRARY_FULL',
  CONTEXT_SAVE_NOT_PENDING = 'CONTEXT_SAVE_NOT_PENDING',
  REPLY_CHOICE_OFF = 'REPLY_CHOICE_OFF',
  REPLY_CHOICE_CLOSED = 'REPLY_CHOICE_CLOSED',
  REPLY_NOT_PICKABLE = 'REPLY_NOT_PICKABLE',
  CONTEXT_SAVE_UNKNOWN_PACK = 'CONTEXT_SAVE_UNKNOWN_PACK',
  CONTEXT_SAVE_UNAVAILABLE = 'CONTEXT_SAVE_UNAVAILABLE',
  // Admin sessions (ADR-204).
  SESSION_NOT_FOUND = 'SESSION_NOT_FOUND',
  // The refresh token belongs to a login that was ended on purpose; the sign-in flow runs as usual.
  SESSION_TERMINATED = 'SESSION_TERMINATED',
  CURRENT_SESSION_CONFIRM_REQUIRED = 'CURRENT_SESSION_CONFIRM_REQUIRED',
  SESSION_ACTIVE_CANNOT_CLEAR = 'SESSION_ACTIVE_CANNOT_CLEAR',
  GLOBAL_PASSWORD_INVALID = 'GLOBAL_PASSWORD_INVALID',
  GLOBAL_PASSWORD_LOCKED = 'GLOBAL_PASSWORD_LOCKED',
  GLOBAL_TOKEN_INVALID = 'GLOBAL_TOKEN_INVALID',
  GLOBAL_PHRASE_INVALID = 'GLOBAL_PHRASE_INVALID',
  // Every service refuses an account that must change its password first (ADR-265).
  PASSWORD_CHANGE_REQUIRED = 'PASSWORD_CHANGE_REQUIRED',
  // file-service refuses a write for a deleted account (410, ADR-266).
  ACCOUNT_DELETED = 'ACCOUNT_DELETED',
  // workspace-service: a chain run that is not FAILED (any more) cannot be resumed.
  RUN_NOT_RESUMABLE = 'RUN_NOT_RESUMABLE',
  // chat-service: the caller already has the maximum number of AI generations in
  // flight at once (concurrency cap, dos-resilience-controls).
  // 429, Retry-After. Never queued — refused so the caller retries once a slot frees.
  GENERATION_CONCURRENCY_LIMIT_EXCEEDED = 'GENERATION_CONCURRENCY_LIMIT_EXCEEDED',
}
