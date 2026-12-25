import { ApiErrorCode, QuotaWindowKind } from '@/enums';
import { ChatLimitAction } from '@/enums/chat-limit-action.enum';
import { ChatLimitKind } from '@/enums/chat-limit-kind.enum';
import type { ApiClientError } from '@/services/shared/api-client';
import type { ChatLimitNotice } from '@/types';
import type { LimitNoticeQuota } from '@/types/chat-limit-notice.types';

const KIND_BY_CODE: ReadonlyMap<string, ChatLimitKind> = new Map([
  [ApiErrorCode.QUOTA_DAILY_EXCEEDED, ChatLimitKind.DailyTokens],
  [ApiErrorCode.QUOTA_WEEKLY_EXCEEDED, ChatLimitKind.WeeklyTokens],
  [ApiErrorCode.QUOTA_MONTHLY_EXCEEDED, ChatLimitKind.MonthlyTokens],
  [ApiErrorCode.PROVIDER_COST_BUDGET_EXCEEDED, ChatLimitKind.PlanUsage],
  [ApiErrorCode.PLAN_DAILY_CHAT_LIMIT_EXCEEDED, ChatLimitKind.DailyChats],
  [ApiErrorCode.PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED, ChatLimitKind.DailyMessages],
  [ApiErrorCode.PLAN_TRIAL_EXPIRED, ChatLimitKind.TrialExpired],
  [ApiErrorCode.PLAN_FEATURE_DISABLED, ChatLimitKind.FeatureDisabled],
  [ApiErrorCode.PAYG_CREDIT_EXHAUSTED, ChatLimitKind.PaygCreditExhausted],
  [ApiErrorCode.PAYG_PROMPT_TOO_EXPENSIVE, ChatLimitKind.PaygPromptTooExpensive],
  [ApiErrorCode.PAYG_MODEL_UNPRICED, ChatLimitKind.PaygModelUnpriced],
  [ApiErrorCode.PAYG_PRICING_UNAVAILABLE, ChatLimitKind.PaygPricingUnavailable],
  [ApiErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED, ChatLimitKind.PaygFreeAllowanceExhausted],
]);

const TITLE_KEY_BY_KIND: Record<ChatLimitKind, string> = {
  [ChatLimitKind.DailyTokens]: 'chat.limits.dailyTokensTitle',
  [ChatLimitKind.WeeklyTokens]: 'chat.limits.weeklyTokensTitle',
  [ChatLimitKind.MonthlyTokens]: 'chat.limits.monthlyTokensTitle',
  [ChatLimitKind.PlanUsage]: 'chat.limits.planUsageTitle',
  [ChatLimitKind.DailyChats]: 'chat.limits.dailyChatsTitle',
  [ChatLimitKind.DailyMessages]: 'chat.limits.dailyMessagesTitle',
  [ChatLimitKind.TrialExpired]: 'chat.limits.trialExpiredTitle',
  [ChatLimitKind.FeatureDisabled]: 'chat.limits.featureDisabledTitle',
  [ChatLimitKind.PaygCreditExhausted]: 'chat.limits.paygCreditExhaustedTitle',
  [ChatLimitKind.PaygPromptTooExpensive]: 'chat.limits.paygPromptTooExpensiveTitle',
  [ChatLimitKind.PaygModelUnpriced]: 'chat.limits.paygModelUnpricedTitle',
  [ChatLimitKind.PaygPricingUnavailable]: 'chat.limits.paygPricingUnavailableTitle',
  [ChatLimitKind.PaygFreeAllowanceExhausted]: 'chat.limits.paygFreeAllowanceExhaustedTitle',
};

const BODY_KEY_BY_KIND: Record<ChatLimitKind, string> = {
  [ChatLimitKind.DailyTokens]: 'chat.limits.dailyTokensBody',
  [ChatLimitKind.WeeklyTokens]: 'chat.limits.weeklyTokensBody',
  [ChatLimitKind.MonthlyTokens]: 'chat.limits.monthlyTokensBody',
  [ChatLimitKind.PlanUsage]: 'chat.limits.planUsageBody',
  [ChatLimitKind.DailyChats]: 'chat.limits.dailyChatsBody',
  [ChatLimitKind.DailyMessages]: 'chat.limits.dailyMessagesBody',
  [ChatLimitKind.TrialExpired]: 'chat.limits.trialExpiredBody',
  [ChatLimitKind.FeatureDisabled]: 'chat.limits.featureDisabledBody',
  [ChatLimitKind.PaygCreditExhausted]: 'chat.limits.paygCreditExhaustedBody',
  [ChatLimitKind.PaygPromptTooExpensive]: 'chat.limits.paygPromptTooExpensiveBody',
  [ChatLimitKind.PaygModelUnpriced]: 'chat.limits.paygModelUnpricedBody',
  [ChatLimitKind.PaygPricingUnavailable]: 'chat.limits.paygPricingUnavailableBody',
  [ChatLimitKind.PaygFreeAllowanceExhausted]: 'chat.limits.paygFreeAllowanceExhaustedBody',
};

/**
 * What the user may buy to clear this refusal.
 *
 * `Upgrade` is NOT the universal answer any more. Two of the four PAYG codes
 * are about the wallet, so they offer credit; the other two are about us, and
 * offering anything at all there would be selling a fix for our own outage.
 */
const ACTION_BY_KIND: Record<ChatLimitKind, ChatLimitAction> = {
  [ChatLimitKind.DailyTokens]: ChatLimitAction.Upgrade,
  [ChatLimitKind.WeeklyTokens]: ChatLimitAction.Upgrade,
  [ChatLimitKind.MonthlyTokens]: ChatLimitAction.Upgrade,
  // The card adds "Add credit" for this one while credit is charged for the user.
  [ChatLimitKind.PlanUsage]: ChatLimitAction.Upgrade,
  [ChatLimitKind.DailyChats]: ChatLimitAction.Upgrade,
  [ChatLimitKind.DailyMessages]: ChatLimitAction.Upgrade,
  [ChatLimitKind.TrialExpired]: ChatLimitAction.Upgrade,
  [ChatLimitKind.FeatureDisabled]: ChatLimitAction.Upgrade,
  [ChatLimitKind.PaygCreditExhausted]: ChatLimitAction.AddCredit,
  [ChatLimitKind.PaygPromptTooExpensive]: ChatLimitAction.AddCredit,
  // An unpriced model is a catalog gap on our side. Buying credit does not
  // publish a price, so the button would take money and change nothing.
  [ChatLimitKind.PaygModelUnpriced]: ChatLimitAction.None,
  [ChatLimitKind.PaygPricingUnavailable]: ChatLimitAction.None,
  // Free allowance spent: a paid plan or credit both clear it, so offer both.
  [ChatLimitKind.PaygFreeAllowanceExhausted]: ChatLimitAction.UpgradeOrAddCredit,
};

const CREDIT_KINDS: ReadonlySet<ChatLimitKind> = new Set([
  ChatLimitKind.PaygCreditExhausted,
  ChatLimitKind.PaygPromptTooExpensive,
  ChatLimitKind.PaygModelUnpriced,
  ChatLimitKind.PaygPricingUnavailable,
]);

/**
 * Turns a send failure into a transcript notice, or nothing.
 *
 * Only limit failures qualify. A provider outage or a network drop is not a
 * decision about this account and does not belong in the conversation as a
 * standing line — those stay toasts.
 *
 * Returns null for anything unrecognised rather than guessing, because a
 * generic "you have hit a limit" printed into somebody's history when the real
 * cause was a 500 is worse than no line at all.
 */
export function resolveChatLimitNotice(error: unknown): ChatLimitNotice | null {
  if (error === null || typeof error !== 'object' || !('code' in error)) {
    return null;
  }

  return resolveChatLimitNoticeFromCode((error as ApiClientError).code);
}

/**
 * The same notice from a bare backend code. The chat 402 for a credit refusal
 * arrives over SSE (the send itself was accepted), so the stream hands over its
 * `code` instead of an HTTP error. Only the limit codes qualify; anything else is
 * null, so a provider failure never becomes a standing limit line.
 */
export function resolveChatLimitNoticeFromCode(
  code: string | null | undefined,
): ChatLimitNotice | null {
  if (code === undefined || code === null) {
    return null;
  }

  const kind = KIND_BY_CODE.get(code);
  return kind === undefined ? null : noticeOf(kind);
}

const NOTICE_KIND_BY_WINDOW: Readonly<Record<QuotaWindowKind, ChatLimitKind>> = {
  [QuotaWindowKind.Day]: ChatLimitKind.DailyTokens,
  [QuotaWindowKind.Week]: ChatLimitKind.WeeklyTokens,
  [QuotaWindowKind.Month]: ChatLimitKind.MonthlyTokens,
  [QuotaWindowKind.BillingPeriod]: ChatLimitKind.MonthlyTokens,
};

/**
 * The notice a user should already be seeing when they OPEN a thread.
 *
 * Before this, the only way to learn the allowance was gone was to type a
 * message and have it refused — so somebody who came back the next hour saw an
 * ordinary composer, wrote a paragraph, and only then found out. The standing
 * fact belongs in the transcript on arrival.
 *
 * The TIGHTEST exhausted window wins, matching the backend gate: being told
 * "daily" when the month is the real wall sends the user back tomorrow to fail
 * again. `limit: null` is unlimited and is skipped; `0` is disabled and blocks.
 * No `windows` array means an older backend, which falls back to the day
 * figures rather than to "no limits".
 */
export function resolveExhaustedQuotaNotice(
  quota: LimitNoticeQuota | null | undefined,
): ChatLimitNotice | null {
  if (!quota || quota.unlimited || quota.adminBypass) {
    return null;
  }
  // The month wall wins over a token window, as the backend gate reports it.
  if (quota.providerCostReached === true) {
    return noticeOf(ChatLimitKind.PlanUsage);
  }
  if (quota.boughtCreditContinues === true) {
    return null;
  }
  const windows =
    quota.windows && quota.windows.length > 0
      ? quota.windows
      : [{ window: QuotaWindowKind.Day, limit: quota.dailyLimit, used: quota.used }];
  const exhausted = windows
    .filter((w) => w.limit !== null && w.used >= w.limit)
    .sort((a, b) => (a.limit ?? 0) - a.used - ((b.limit ?? 0) - b.used));
  const blocking = exhausted[0];
  return blocking === undefined ? null : noticeOf(NOTICE_KIND_BY_WINDOW[blocking.window]);
}

function noticeOf(kind: ChatLimitKind): ChatLimitNotice {
  return {
    kind,
    titleKey: TITLE_KEY_BY_KIND[kind],
    bodyKey: BODY_KEY_BY_KIND[kind],
    action: ACTION_BY_KIND[kind],
    showCreditDisclaimer: CREDIT_KINDS.has(kind),
  };
}
