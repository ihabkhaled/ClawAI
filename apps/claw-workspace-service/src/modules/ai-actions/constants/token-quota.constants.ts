import { BillingErrorCode, QuotaWindow } from '@claw/shared-types';

/**
 * The smallest reply worth producing; mirrors chat-service's MIN_USEFUL_OUTPUT_TOKENS, so a local workspace
 * action is refused exactly where a chat message would be.
 */
export const MIN_USEFUL_OUTPUT_TOKENS = 64;

/** The refusal each blocked window answers with, the codes the frontend already maps. */
export const TOKEN_QUOTA_ERROR_CODES: Readonly<Record<QuotaWindow, BillingErrorCode>> = {
  [QuotaWindow.DAY]: BillingErrorCode.QUOTA_DAILY_EXCEEDED,
  [QuotaWindow.WEEK]: BillingErrorCode.QUOTA_WEEKLY_EXCEEDED,
  [QuotaWindow.MONTH]: BillingErrorCode.QUOTA_MONTHLY_EXCEEDED,
  [QuotaWindow.BILLING_PERIOD]: BillingErrorCode.QUOTA_MONTHLY_EXCEEDED,
};

export const TOKEN_QUOTA_MESSAGE_KEY = 'workspace.ai_action.token_quota_exceeded';
