import { describe, expect, it } from 'vitest';

import {
  SPEECH_ITEM_MAX_COST_MICRO_USD,
  SPEECH_ITEM_MAX_SECONDS,
  SPEECH_PLATFORM_DAILY_BUDGET_MICRO_USD,
} from '../../constants/media-speech.constants';
import { SpeechRefusal } from '../../enums/speech-refusal.enum';
import { decideSpeech } from '../speech-budget.utility';
import type { SpeechDecisionInput } from '../../types/media-speech.types';

const base: SpeechDecisionInput = {
  enabled: true,
  plan: { readable: true, isAdmin: false, monthlyMediaMinutes: 30, monthlyBudgetMicroUsd: null },
  usage: {
    userMonthSeconds: 0,
    platformDayMicroUsd: 0,
    userMonthSpentMicroUsd: 0,
    userHeldMicroUsd: 0,
  },
};

const decide = (patch: {
  enabled?: boolean;
  plan?: Partial<SpeechDecisionInput['plan']>;
  usage?: Partial<SpeechDecisionInput['usage']>;
}): ReturnType<typeof decideSpeech> =>
  decideSpeech({
    enabled: patch.enabled ?? true,
    plan: { ...base.plan, ...patch.plan },
    usage: { ...base.usage, ...patch.usage },
  });

describe('decideSpeech: who may spend platform money on speech to text', () => {
  it('grants one item cap of seconds and money inside the plan allowance', () => {
    expect(decide({})).toEqual({
      allowed: true,
      seconds: SPEECH_ITEM_MAX_SECONDS,
      maxCostMicroUsd: SPEECH_ITEM_MAX_COST_MICRO_USD,
    });
  });

  it('grants only the minutes that are left this month', () => {
    const result = decide({ usage: { userMonthSeconds: 30 * 60 - 90 } });
    expect(result).toMatchObject({ allowed: true, seconds: 90 });
  });

  it.each([
    [{ enabled: false }, SpeechRefusal.SWITCHED_OFF],
    [{ plan: { readable: false } }, SpeechRefusal.PLAN_UNREADABLE],
    [{ plan: { monthlyMediaMinutes: 0 } }, SpeechRefusal.NOT_IN_PLAN],
    [{ usage: { userMonthSeconds: 30 * 60 - 5 } }, SpeechRefusal.MONTH_USED],
    [
      { usage: { platformDayMicroUsd: SPEECH_PLATFORM_DAILY_BUDGET_MICRO_USD } },
      SpeechRefusal.PLATFORM_BUDGET,
    ],
    [
      {
        plan: { monthlyBudgetMicroUsd: 200_000 },
        usage: { userMonthSpentMicroUsd: 40_000, userHeldMicroUsd: 20_000 },
      },
      SpeechRefusal.MONEY_BUDGET,
    ],
  ])('refuses %o', (patch, reason) => {
    expect(decide(patch)).toEqual({ allowed: false, reason });
  });

  it('never lets the money cap of one item exceed what is left of the platform day', () => {
    const result = decide({
      usage: { platformDayMicroUsd: SPEECH_PLATFORM_DAILY_BUDGET_MICRO_USD - 50_000 },
    });
    expect(result).toMatchObject({ allowed: true, maxCostMicroUsd: 50_000 });
  });

  it('gives an admin no monthly allowance bound but keeps the platform day and item caps', () => {
    const admin = { isAdmin: true, monthlyMediaMinutes: 0, monthlyBudgetMicroUsd: 1 };
    expect(decide({ plan: admin })).toMatchObject({
      allowed: true,
      seconds: SPEECH_ITEM_MAX_SECONDS,
    });
    expect(
      decide({
        plan: admin,
        usage: { platformDayMicroUsd: SPEECH_PLATFORM_DAILY_BUDGET_MICRO_USD },
      }),
    ).toEqual({ allowed: false, reason: SpeechRefusal.PLATFORM_BUDGET });
    expect(decide({ enabled: false, plan: admin })).toEqual({
      allowed: false,
      reason: SpeechRefusal.SWITCHED_OFF,
    });
  });
});
