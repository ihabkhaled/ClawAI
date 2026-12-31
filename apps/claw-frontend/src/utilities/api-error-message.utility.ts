import {
  HTTP_CLIENT_ERROR_STATUS_MAX,
  HTTP_CLIENT_ERROR_STATUS_MIN,
} from '@/constants/api.constants';
import { DEEP_RESEARCH_ERROR_KEYS } from '@/constants/deep-research-chat.constants';
import { ApiErrorCode } from '@/enums';
import type { ApiClientError } from '@/services/shared/api-client';
import type { TranslateFunction } from '@/types';

import { fileUploadErrorKey } from './file-upload-error.utility';
import { translateRateLimitError } from './rate-limit.utility';

const API_ERROR_MESSAGE_KEY_BY_CODE: ReadonlyMap<string, string> = new Map<string, string>([
  [ApiErrorCode.PLAN_TRIAL_EXPIRED, 'chat.errors.planTrialExpired'],
  ...DEEP_RESEARCH_ERROR_KEYS,
  [ApiErrorCode.PASSWORD_CHANGE_REQUIRED, 'auth.mustChangePasswordBody'],
  [ApiErrorCode.ACCOUNT_DELETED, 'codeLabels.apiErrors.accountDeleted'],
  [ApiErrorCode.RUN_NOT_RESUMABLE, 'codeLabels.chainRun.notResumable'],
  [ApiErrorCode.ROLE_NOT_ASSIGNABLE, 'featureAccess.errors.ROLE_NOT_ASSIGNABLE'],
  [ApiErrorCode.ROLE_HAS_USERS, 'featureAccess.errors.ROLE_HAS_USERS'],
  [ApiErrorCode.ROLE_SLUG_TAKEN, 'featureAccess.errors.ROLE_SLUG_TAKEN'],
  [ApiErrorCode.ROLE_SYSTEM_PROTECTED, 'featureAccess.errors.ROLE_SYSTEM_PROTECTED'],
  [ApiErrorCode.ROLE_ADMIN_LOCKOUT, 'featureAccess.errors.ROLE_ADMIN_LOCKOUT'],
  [ApiErrorCode.FEATURE_NOT_PERMITTED, 'featureAccess.errors.FEATURE_NOT_PERMITTED'],
  [ApiErrorCode.FEATURE_NOT_IN_PLAN, 'featureAccess.errors.FEATURE_NOT_IN_PLAN'],
  [ApiErrorCode.FEATURE_PLATFORM_CLOSED, 'featureAccess.errors.FEATURE_PLATFORM_CLOSED'],
  [ApiErrorCode.FEATURE_ACCESS_UNAVAILABLE, 'featureAccess.errors.FEATURE_ACCESS_UNAVAILABLE'],
  [ApiErrorCode.LOCAL_ONLY_CLOUD_MODEL_BLOCKED, 'chat.errors.localOnlyConversationCloudModel'],
  [ApiErrorCode.PRIVACY_FIRST_NO_LOCAL_MODEL, 'chat.errors.privacyFirstNoLocalModel'],
  [ApiErrorCode.LIVE_SESSION_LIMIT, 'featureAccess.errors.LIVE_SESSION_LIMIT'],
  [ApiErrorCode.MESSAGE_NOT_EDITABLE, 'chat.errors.messageNotEditable'],
  [ApiErrorCode.MESSAGE_EDIT_UNCHANGED, 'chat.errors.messageEditUnchanged'],
  [ApiErrorCode.QUOTA_DAILY_EXCEEDED, 'chat.errors.dailyTokenLimitExceeded'],
  [ApiErrorCode.QUOTA_WEEKLY_EXCEEDED, 'chat.errors.weeklyTokenLimitExceeded'],
  [ApiErrorCode.QUOTA_MONTHLY_EXCEEDED, 'chat.errors.monthlyTokenLimitExceeded'],
  [ApiErrorCode.PROVIDER_COST_BUDGET_EXCEEDED, 'chat.errors.planUsageLimitReached'],
  [ApiErrorCode.PLAN_DAILY_CHAT_LIMIT_EXCEEDED, 'chat.errors.dailyChatLimitExceeded'],
  [ApiErrorCode.PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED, 'chat.errors.dailyMessageLimitExceeded'],
  [
    ApiErrorCode.PLAN_WORKSPACE_CONNECTION_LIMIT_EXCEEDED,
    'chat.errors.workspaceConnectionLimitExceeded',
  ],
  [ApiErrorCode.PLAN_CONTEXT_PACK_LIMIT_EXCEEDED, 'chat.errors.contextPackLimitExceeded'],
  [ApiErrorCode.PLAN_MEMORY_ITEM_LIMIT_EXCEEDED, 'chat.errors.memoryItemLimitExceeded'],
  [ApiErrorCode.PLAN_TRIAL_NOT_FOUND, 'admin.errors.planTrialNotFound'],
  [ApiErrorCode.PLAN_TRIAL_SUPERSEDED, 'admin.errors.planTrialSuperseded'],
  [ApiErrorCode.PLAN_TRIAL_LENGTH_MISSING, 'adminPlans.form.trialDaysInvalid'],
  [ApiErrorCode.PLAN_GRANT_DURATION_INVALID, 'admin.errors.planGrantDurationInvalid'],
  [ApiErrorCode.PLAN_GRANT_REASON_REQUIRED, 'admin.errors.planGrantReasonRequired'],
  [ApiErrorCode.SUPER_ADMIN_IMMUTABLE, 'admin.errors.superAdminImmutable'],
  [ApiErrorCode.SUPER_ADMIN_SELF_LOCKED, 'admin.errors.superAdminSelfLocked'],
  [ApiErrorCode.SUPER_ADMIN_REQUIRED, 'admin.errors.superAdminRequired'],
  [ApiErrorCode.ACCOUNT_BANNED, 'auth.loginBannedGeneric'],
  [ApiErrorCode.BOT_CHECK_REQUIRED, 'auth.botCheck.requiredDescription'],
  [ApiErrorCode.BOT_CHECK_FAILED, 'auth.botCheck.failedDescription'],
  [ApiErrorCode.DISPOSABLE_EMAIL, 'auth.botCheck.disposableEmail'],
  [ApiErrorCode.EMAIL_DOMAIN_UNDELIVERABLE, 'auth.botCheck.emailUndeliverable'],
  [ApiErrorCode.SIGNUP_TEMPORARILY_LIMITED, 'auth.botCheck.signupLimitedFallback'],
  [ApiErrorCode.SIGNUP_UNAVAILABLE, 'auth.signupUnavailable.description'],
  [ApiErrorCode.CANNOT_BAN_SELF, 'admin.errors.cannotBanSelf'],
  [ApiErrorCode.USER_NOT_BANNED, 'admin.errors.userNotBanned'],
  [ApiErrorCode.CANNOT_SET_OWN_PASSWORD, 'admin.errors.cannotSetOwnPassword'],
  [ApiErrorCode.INVALID_CURRENT_PASSWORD, 'settings.currentPasswordIncorrect'],
  [ApiErrorCode.SAME_PASSWORD_ERROR, 'settings.newPasswordSameAsCurrent'],
  [ApiErrorCode.SESSION_NOT_FOUND, 'adminSessions.errors.sessionNotFound'],
  [ApiErrorCode.CURRENT_SESSION_CONFIRM_REQUIRED, 'adminSessions.errors.currentSessionConfirm'],
  [ApiErrorCode.SESSION_ACTIVE_CANNOT_CLEAR, 'adminSessions.errors.activeCannotClear'],
  [ApiErrorCode.GLOBAL_PASSWORD_INVALID, 'adminSessions.errors.passwordInvalid'],
  [ApiErrorCode.GLOBAL_PASSWORD_LOCKED, 'adminSessions.errors.passwordLocked'],
  [ApiErrorCode.GLOBAL_TOKEN_INVALID, 'adminSessions.errors.tokenInvalid'],
  [ApiErrorCode.GLOBAL_PHRASE_INVALID, 'adminSessions.errors.phraseInvalid'],
  [ApiErrorCode.ANTIVIRUS_UNAVAILABLE, 'files.antivirusUnavailable'],
  [ApiErrorCode.IMAGE_MASK_INVALID, 'chat.maskEdit.refusal.invalid'],
  [ApiErrorCode.IMAGE_MASK_NOT_SUPPORTED, 'chat.maskEdit.refusal.notSupported'],
  [ApiErrorCode.IMAGE_TOO_MANY_REFERENCES, 'chat.maskEdit.refusal.tooManyNoMax'],
  [ApiErrorCode.IMAGE_GENERATION_DISABLED, 'chat.maskEdit.refusal.picturesOff'],
  [ApiErrorCode.CONTENT_NOT_ALLOWED, 'chat.maskEdit.refusal.contentNotAllowed'],
  [ApiErrorCode.CONTENT_CHECK_UNAVAILABLE, 'chat.maskEdit.refusal.contentCheckUnavailable'],
  [ApiErrorCode.PROMPT_LIBRARY_FULL, 'promptLibrary.limitReached'],
  [ApiErrorCode.ATTACHMENT_NOT_FOUND, 'chat.errors.attachmentNotFound'],
  [ApiErrorCode.QUOTE_SOURCE_NOT_FOUND, 'chat.quote.sourceMissing'],
  [ApiErrorCode.CONTEXT_SAVE_NOT_PENDING, 'chat.contextSave.notPending'],
  [ApiErrorCode.REPLY_CHOICE_OFF, 'replyChoice.off'],
  [ApiErrorCode.REPLY_CHOICE_CLOSED, 'replyChoice.closed'],
  [ApiErrorCode.REPLY_NOT_PICKABLE, 'replyChoice.failed'],
  [ApiErrorCode.CONTEXT_SAVE_UNKNOWN_PACK, 'chat.contextSave.notPending'],
  [ApiErrorCode.CONTEXT_SAVE_UNAVAILABLE, 'chat.contextSave.reasons.UNAVAILABLE'],
  [ApiErrorCode.GENERATION_CONCURRENCY_LIMIT_EXCEEDED, 'chat.errors.concurrencyLimitExceeded'],
]);

function isClientErrorStatus(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return (
    typeof status === 'number' &&
    status >= HTTP_CLIENT_ERROR_STATUS_MIN &&
    status <= HTTP_CLIENT_ERROR_STATUS_MAX
  );
}

/**
 * `uploadSurface`: the text is for a file upload. A refusal the server answered with a 4xx that has no sentence
 * here reads as `fallback` (the caller's generic, translated upload failure), never the server's English.
 */
export function resolveApiErrorMessage(
  error: unknown,
  t: TranslateFunction,
  fallback: string,
  options?: { uploadSurface?: boolean },
): string {
  if (error !== null && typeof error === 'object' && 'code' in error) {
    const apiError = error as ApiClientError;
    const messageKey =
      apiError.code === undefined ? undefined : API_ERROR_MESSAGE_KEY_BY_CODE.get(apiError.code);
    if (messageKey !== undefined) {
      return t(messageKey);
    }
  }

  const uploadKey = fileUploadErrorKey(error);
  if (uploadKey !== null) {
    return t(uploadKey);
  }

  // A sign-in / sign-up 429 says how long to wait, in the reader's language.
  const rateLimited = translateRateLimitError(error, t);
  if (rateLimited !== null) {
    return rateLimited;
  }

  if (options?.uploadSurface === true && isClientErrorStatus(error)) {
    return fallback;
  }

  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return fallback;
}
