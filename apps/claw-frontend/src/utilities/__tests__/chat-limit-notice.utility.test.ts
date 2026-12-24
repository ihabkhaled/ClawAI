import { describe, expect, it } from 'vitest';

import { ApiErrorCode, QuotaWindowKind } from '@/enums';
import { ChatLimitAction } from '@/enums/chat-limit-action.enum';
import { ChatLimitKind } from '@/enums/chat-limit-kind.enum';
import type { EntitlementQuota } from '@/types';
import {
  resolveChatLimitNotice,
  resolveChatLimitNoticeFromCode,
  resolveExhaustedQuotaNotice,
} from '@/utilities/chat-limit-notice.utility';

describe('resolveChatLimitNotice', () => {
  it('names the window that was hit, not just "a limit"', () => {
    // A line that stays in the conversation has to say which ceiling and over
    // what period; a toast could get away with one generic string.
    expect(resolveChatLimitNotice({ code: ApiErrorCode.QUOTA_DAILY_EXCEEDED })?.kind).toBe(
      ChatLimitKind.DailyTokens,
    );
    expect(resolveChatLimitNotice({ code: ApiErrorCode.QUOTA_WEEKLY_EXCEEDED })?.kind).toBe(
      ChatLimitKind.WeeklyTokens,
    );
    expect(resolveChatLimitNotice({ code: ApiErrorCode.QUOTA_MONTHLY_EXCEEDED })?.kind).toBe(
      ChatLimitKind.MonthlyTokens,
    );
  });

  it('covers the per-day chat and message ceilings, which are enforced today', () => {
    expect(
      resolveChatLimitNotice({ code: ApiErrorCode.PLAN_DAILY_CHAT_LIMIT_EXCEEDED })?.kind,
    ).toBe(ChatLimitKind.DailyChats);
    expect(
      resolveChatLimitNotice({ code: ApiErrorCode.PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED })?.kind,
    ).toBe(ChatLimitKind.DailyMessages);
  });

  it('covers the trial wall, which is a different thing from a quota', () => {
    // Free is a 30-day trial, so day 31 is not "you used your allowance".
    expect(resolveChatLimitNotice({ code: ApiErrorCode.PLAN_TRIAL_EXPIRED })?.kind).toBe(
      ChatLimitKind.TrialExpired,
    );
  });

  it('gives every kind its own title and body key', () => {
    const daily = resolveChatLimitNotice({ code: ApiErrorCode.QUOTA_DAILY_EXCEEDED });
    const trial = resolveChatLimitNotice({ code: ApiErrorCode.PLAN_TRIAL_EXPIRED });

    expect(daily?.titleKey).not.toBe(trial?.titleKey);
    expect(daily?.bodyKey).not.toBe(trial?.bodyKey);
  });

  it('returns nothing for a failure that is not about this account', () => {
    // A provider outage printed into somebody's history as "you hit a limit" is
    // worse than no line at all.
    expect(resolveChatLimitNotice({ code: 'ALL_PROVIDERS_FAILED' })).toBeNull();
    expect(resolveChatLimitNotice(new Error('network down'))).toBeNull();
    expect(resolveChatLimitNotice(null)).toBeNull();
    expect(resolveChatLimitNotice(undefined)).toBeNull();
    expect(resolveChatLimitNotice({})).toBeNull();
    expect(resolveChatLimitNotice({ code: undefined })).toBeNull();
  });
});

describe('resolveExhaustedQuotaNotice', () => {
  const quota = (
    windows: { window: QuotaWindowKind; limit: number | null; used: number }[],
  ): EntitlementQuota => ({
    dailyLimit: 20_000,
    used: 0,
    remaining: 20_000,
    windows,
    unlimited: false,
    adminBypass: false,
  });

  it('shows the notice on arrival, before the user types anything', () => {
    const notice = resolveExhaustedQuotaNotice(
      quota([{ window: QuotaWindowKind.Day, limit: 20_000, used: 20_000 }]),
    );
    expect(notice?.kind).toBe(ChatLimitKind.DailyTokens);
  });

  it('names the MONTH when the day still has room', () => {
    // Saying "daily" here sends the user back tomorrow to fail again.
    const notice = resolveExhaustedQuotaNotice(
      quota([
        { window: QuotaWindowKind.Day, limit: 20_000, used: 0 },
        { window: QuotaWindowKind.Month, limit: 300_000, used: 300_000 },
      ]),
    );
    expect(notice?.kind).toBe(ChatLimitKind.MonthlyTokens);
  });

  it('stays silent while any allowance is left', () => {
    expect(
      resolveExhaustedQuotaNotice(
        quota([{ window: QuotaWindowKind.Day, limit: 20_000, used: 19_999 }]),
      ),
    ).toBeNull();
  });

  it('treats a null limit as unlimited, not as zero', () => {
    expect(
      resolveExhaustedQuotaNotice(
        quota([{ window: QuotaWindowKind.Week, limit: null, used: 900_000 }]),
      ),
    ).toBeNull();
  });

  it('never nags an admin or an unlimited plan', () => {
    expect(
      resolveExhaustedQuotaNotice({
        dailyLimit: 0,
        used: 0,
        remaining: 0,
        unlimited: true,
        adminBypass: true,
      }),
    ).toBeNull();
  });

  it('falls back to the day figures when the backend sends no windows', () => {
    expect(
      resolveExhaustedQuotaNotice({
        dailyLimit: 20_000,
        used: 20_000,
        remaining: 0,
        unlimited: false,
        adminBypass: false,
      })?.kind,
    ).toBe(ChatLimitKind.DailyTokens);
  });
});

describe('spent free credit-model requests (ADR-142 update)', () => {
  it('is its own kind with its own copy, never the empty-wallet line', () => {
    const notice = resolveChatLimitNotice({ code: ApiErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED });

    expect(notice).toMatchObject({
      kind: ChatLimitKind.PaygFreeAllowanceExhausted,
      titleKey: 'chat.limits.paygFreeAllowanceExhaustedTitle',
      bodyKey: 'chat.limits.paygFreeAllowanceExhaustedBody',
    });
  });

  it('offers an upgrade AND credit, because either one clears it', () => {
    expect(resolveChatLimitNoticeFromCode('PAYG_FREE_ALLOWANCE_EXHAUSTED')?.action).toBe(
      ChatLimitAction.UpgradeOrAddCredit,
    );
  });

  it('keeps an empty wallet on add credit only', () => {
    expect(resolveChatLimitNoticeFromCode('PAYG_CREDIT_EXHAUSTED')?.action).toBe(
      ChatLimitAction.AddCredit,
    );
  });
});

describe('resolveChatLimitNoticeFromCode (the SSE path)', () => {
  it.each([undefined, null, 'PROVIDER_CREDIT_EXHAUSTED', 'ALL_PROVIDERS_FAILED', 'NOPE'])(
    'is null for %s: a provider failure is not a standing limit line',
    (code) => {
      expect(resolveChatLimitNoticeFromCode(code)).toBeNull();
    },
  );

  it.each([
    ['PAYG_CREDIT_EXHAUSTED', ChatLimitKind.PaygCreditExhausted],
    ['PAYG_PROMPT_TOO_EXPENSIVE', ChatLimitKind.PaygPromptTooExpensive],
    ['PAYG_MODEL_UNPRICED', ChatLimitKind.PaygModelUnpriced],
    ['PAYG_PRICING_UNAVAILABLE', ChatLimitKind.PaygPricingUnavailable],
    ['PAYG_FREE_ALLOWANCE_EXHAUSTED', ChatLimitKind.PaygFreeAllowanceExhausted],
    ['QUOTA_DAILY_EXCEEDED', ChatLimitKind.DailyTokens],
  ])('turns %s into a notice', (code, kind) => {
    expect(resolveChatLimitNoticeFromCode(code)?.kind).toBe(kind);
  });
});

describe('plan usage limit (provider cost)', () => {
  const quota = {
    dailyLimit: 20_000,
    used: 0,
    remaining: 20_000,
    unlimited: false,
    adminBypass: false,
  };

  it('names the month limit of the plan and offers the same next step as the token card', () => {
    const notice = resolveChatLimitNotice({ code: ApiErrorCode.PROVIDER_COST_BUDGET_EXCEEDED });

    expect(notice).toEqual({
      kind: ChatLimitKind.PlanUsage,
      titleKey: 'chat.limits.planUsageTitle',
      bodyKey: 'chat.limits.planUsageBody',
      action: ChatLimitAction.Upgrade,
      showCreditDisclaimer: false,
    });
  });

  it('shows the card on arrival, ahead of a token window', () => {
    const notice = resolveExhaustedQuotaNotice({
      ...quota,
      used: 20_000,
      providerCostReached: true,
    });

    expect(notice?.kind).toBe(ChatLimitKind.PlanUsage);
  });

  it('shows nothing for an absent field or an unlimited or admin account', () => {
    expect(resolveExhaustedQuotaNotice(quota)).toBeNull();
    for (const bypass of [{ unlimited: true }, { adminBypass: true }]) {
      expect(
        resolveExhaustedQuotaNotice({
          ...quota,
          ...bypass,
          providerCostReached: true,
        }),
      ).toBeNull();
    }
  });
});
