import { DeepResearchEligibilityReason, type DeepResearchQuote } from '@claw/shared-types';

import { DeepResearchGateKind } from '@/enums/deep-research-chat.enum';
import type { DeepResearchBudgetChoice } from '@/types/deep-research-chat.types';
import { clampBudget } from '@/utilities/deep-research-budget.utility';

/** The quote's own range, starting at `wanted` or at the server's suggestion; null when it has none. */
export function quoteBudgetOf(
  quote: DeepResearchQuote,
  wanted?: number | null,
): DeepResearchBudgetChoice | null {
  const { minMicroUsd, maxMicroUsd, suggestedMicroUsd } = quote.limit;
  if (minMicroUsd <= 0 || minMicroUsd > maxMicroUsd) {
    return null;
  }
  const choice = { minMicroUsd, maxMicroUsd, initialMicroUsd: 0 };
  return { ...choice, initialMicroUsd: clampBudget(choice, wanted ?? suggestedMicroUsd) };
}

/** What the box says about keeping the report; null when the server did not say. */
export function retentionLineOf(
  days: number | null | undefined,
): { key: string; params?: { days: number } } | null {
  if (days === null || days === undefined || !Number.isInteger(days) || days < 0) {
    return null;
  }
  return days === 0
    ? { key: 'deepResearchJobs.quote.keptForever' }
    : { key: 'deepResearchJobs.quote.kept', params: { days } };
}

/** The box for a person the server will not quote: the top-up offer, or why nothing can start. */
export function quoteRefusalOf(reason: DeepResearchEligibilityReason): {
  kind: DeepResearchGateKind;
  noticeKey: string;
} {
  if (reason === DeepResearchEligibilityReason.NO_CREDIT) {
    return {
      kind: DeepResearchGateKind.NO_CREDIT,
      noticeKey: 'deepResearchChat.blocked.noCreditOrLimit',
    };
  }
  const noticeKeys: Partial<Record<DeepResearchEligibilityReason, string>> = {
    [DeepResearchEligibilityReason.NOT_PAID_PLAN]: 'deepResearchChat.blocked.planOff',
    [DeepResearchEligibilityReason.EMAIL_NOT_VERIFIED]: 'deepResearchChat.blocked.emailNotVerified',
    [DeepResearchEligibilityReason.ACCOUNT_TOO_NEW]: 'deepResearchChat.blocked.accountTooNew',
    [DeepResearchEligibilityReason.PLAN_UNREADABLE]: 'deepResearchChat.blocked.planUnreadable',
    [DeepResearchEligibilityReason.DAILY_SPEND_LIMIT]: 'deepResearchJobs.quote.dailyLimit',
  };
  return {
    kind: DeepResearchGateKind.BLOCKED,
    noticeKey: noticeKeys[reason] ?? 'deepResearchJobs.quote.unavailable',
  };
}
