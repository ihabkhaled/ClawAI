import { describe, expect, it } from 'vitest';

import { LIVE_COUNCIL_DEFAULT_CHAIN } from '@/constants/live-model-chain.constants';
import { LIVE_SERVER_PULL_PLATFORMS } from '@/constants/live.constants';
import { LiveModelChainKind } from '@/enums/live-model-chain.enum';
import { LivePlatform, LiveVisionBilling } from '@/enums/live.enum';
import type { LivePolicyConfig } from '@/types/live-admin.types';
import {
  liveFormValuesToPolicy,
  liveMinutesInputToSeconds,
  livePolicyToFormValues,
  liveSecondsToMinutesInput,
} from '@/utilities/live-policy-form.utility';

const CONFIG: LivePolicyConfig = {
  featureEnabled: true,
  killSwitch: false,
  plans: {
    free: { freeSecondsPerMonth: 1800, paidMicroUsdPerMinute: 20_000 },
    pro: { freeSecondsPerMonth: 36_000, paidMicroUsdPerMinute: 20_000 },
  },
  defaultPlan: { freeSecondsPerMonth: 1800, paidMicroUsdPerMinute: 20_000 },
  visionBilling: LiveVisionBilling.ACTUAL_COST,
  graceSeconds: 60,
  maxActiveStreams: 10,
  maxSessionsPerUser: 2,
  sessionsPerUserPerHour: 10,
  dailyBudgetMicroUsd: 20_000_000,
  budgetSoftStopPercent: 80,
  summaryModelChain: [{ connector: 'GEMINI', model: 'gemini-flash', style: 'OPENAI_COMPAT' }],
  visionModelChain: [{ connector: 'GEMINI', model: 'gemini-vision', style: 'OPENAI_COMPAT' }],
};

describe('minutes <-> seconds', () => {
  it('converts both ways, including fractional minutes', () => {
    expect(liveSecondsToMinutesInput(1800)).toBe('30');
    expect(liveSecondsToMinutesInput(90)).toBe('1.5');
    expect(liveMinutesInputToSeconds('30')).toBe(1800);
    expect(liveMinutesInputToSeconds('1.5')).toBe(90);
  });

  it('rejects negative, empty and malformed minutes', () => {
    expect(liveMinutesInputToSeconds('-1')).toBeNull();
    expect(liveMinutesInputToSeconds('')).toBeNull();
    expect(liveMinutesInputToSeconds('1.2.3')).toBeNull();
    expect(liveMinutesInputToSeconds('abc')).toBeNull();
  });
});

describe('policy form round trip', () => {
  it('shows minutes and dollars', () => {
    const values = livePolicyToFormValues(CONFIG);
    expect(values.plans).toEqual([
      {
        plan: 'free',
        freeMinutes: '30',
        paidUsdPerMinute: '0.02',
        recordedVideoMinutes: '',
        concurrentSessions: '',
      },
      {
        plan: 'pro',
        freeMinutes: '600',
        paidUsdPerMinute: '0.02',
        recordedVideoMinutes: '',
        concurrentSessions: '',
      },
    ]);
    expect(values.dailyBudgetUsd).toBe('20');
  });

  it('stores seconds and integer micro-USD, keeping the chains it does not edit', () => {
    const values = livePolicyToFormValues(CONFIG);
    values.plans[0] = {
      plan: 'free',
      freeMinutes: '45',
      paidUsdPerMinute: '0.03',
      recordedVideoMinutes: '',
      concurrentSessions: '',
    };
    values.dailyBudgetUsd = '25.5';
    const result = liveFormValuesToPolicy(values, CONFIG);
    expect(result.invalidField).toBeNull();
    expect(result.config?.plans.free).toEqual({
      freeSecondsPerMonth: 2700,
      paidMicroUsdPerMinute: 30_000,
    });
    expect(result.config?.dailyBudgetMicroUsd).toBe(25_500_000);
    expect(result.config?.summaryModelChain).toEqual(CONFIG.summaryModelChain);
  });

  it('names the first invalid field', () => {
    const values = livePolicyToFormValues(CONFIG);
    values.plans[1] = {
      plan: 'pro',
      freeMinutes: 'x',
      paidUsdPerMinute: '0.02',
      recordedVideoMinutes: '',
      concurrentSessions: '',
    };
    expect(liveFormValuesToPolicy(values, CONFIG)).toEqual({
      config: null,
      invalidField: 'plans.pro.freeMinutes',
    });
    const budget = { ...livePolicyToFormValues(CONFIG), dailyBudgetUsd: '1.1234567' };
    expect(liveFormValuesToPolicy(budget, CONFIG).invalidField).toBe('dailyBudgetUsd');
    const grace = { ...livePolicyToFormValues(CONFIG), graceSeconds: '1.5' };
    expect(liveFormValuesToPolicy(grace, CONFIG).invalidField).toBe('graceSeconds');
  });
});

describe('server pull platforms', () => {
  it('stores exactly the platforms chosen, in the server order, never Discord', () => {
    const values = livePolicyToFormValues({
      ...CONFIG,
      serverPullPlatforms: [LivePlatform.TWITCH],
    });
    expect(values.serverPullPlatforms).toEqual([LivePlatform.TWITCH]);
    values.serverPullPlatforms = [LivePlatform.TWITCH, LivePlatform.YOUTUBE];
    expect(liveFormValuesToPolicy(values, CONFIG).config?.serverPullPlatforms).toEqual([
      LivePlatform.YOUTUBE,
      LivePlatform.TWITCH,
    ]);
    values.serverPullPlatforms = [];
    expect(liveFormValuesToPolicy(values, CONFIG).config?.serverPullPlatforms).toEqual([]);
  });

  it('treats a version saved before the field existed as every platform', () => {
    const values = livePolicyToFormValues(CONFIG);
    expect(values.serverPullPlatforms).toEqual([...LIVE_SERVER_PULL_PLATFORMS]);
    expect(values.serverPullPlatforms).not.toContain(LivePlatform.DISCORD);
  });
});

describe('per-plan limits and the added fields', () => {
  it('leaves a blank per-plan limit OUT and keeps unknown keys', () => {
    const base = {
      ...CONFIG,
      plans: { free: { ...CONFIG.defaultPlan, maxConcurrentSessions: 3, futureKey: 1 } },
    } as unknown as LivePolicyConfig;
    const values = livePolicyToFormValues(base);
    expect(values.plans[0]?.concurrentSessions).toBe('3');
    values.plans = values.plans.map((row) => ({ ...row, concurrentSessions: '' }));
    expect(liveFormValuesToPolicy(values, base).config?.plans.free).toEqual({
      freeSecondsPerMonth: 1800,
      paidMicroUsdPerMinute: 20_000,
      futureKey: 1,
    });
  });

  it('stores recorded minutes as seconds and refuses out-of-range limits', () => {
    const values = livePolicyToFormValues(CONFIG);
    values.defaultPlan = { ...values.defaultPlan, recordedVideoMinutes: '90' };
    expect(liveFormValuesToPolicy(values, CONFIG).config?.defaultPlan.recordedVideoMaxSeconds).toBe(
      5400,
    );
    values.defaultPlan = { ...values.defaultPlan, recordedVideoMinutes: '721' };
    expect(liveFormValuesToPolicy(values, CONFIG).invalidField).toBe('plans..recordedVideoMinutes');
    values.defaultPlan = {
      ...values.defaultPlan,
      recordedVideoMinutes: '',
      concurrentSessions: '101',
    };
    expect(liveFormValuesToPolicy(values, CONFIG).invalidField).toBe('plans..concurrentSessions');
  });

  it('edits the context card, vision billing and the Twitch id, omitting a blank id', () => {
    const values = livePolicyToFormValues({ ...CONFIG, twitchClientId: 'abc123' });
    expect(values.contextBrief.maxKeywords).toBe('300');
    values.visionBilling = LiveVisionBilling.INCLUDED;
    values.twitchClientId = '';
    values.contextBrief = { ...values.contextBrief, maxQueries: '4' };
    const config = liveFormValuesToPolicy(values, { ...CONFIG, twitchClientId: 'abc123' }).config;
    expect(config?.visionBilling).toBe(LiveVisionBilling.INCLUDED);
    expect(config?.contextBrief?.maxQueries).toBe(4);
    expect(config !== null && config !== undefined && 'twitchClientId' in config).toBe(false);
    values.contextBrief = { ...values.contextBrief, maxQueries: '13' };
    expect(liveFormValuesToPolicy(values, CONFIG).invalidField).toBe('contextBrief.maxQueries');
    values.contextBrief = { ...values.contextBrief, maxQueries: '4' };
    values.twitchClientId = 'bad id!';
    expect(liveFormValuesToPolicy(values, CONFIG).invalidField).toBe('twitchClientId');
  });
});

describe('model chains', () => {
  const ollama = { connector: 'OLLAMA', model: 'gemma4:31b', style: 'OLLAMA' };

  it('round-trips the main, vision and council chains', () => {
    const council = [ollama, { ...ollama, model: 'deepseek-v4.1-flash' }];
    const values = livePolicyToFormValues({ ...CONFIG, councilModelChain: council });
    expect(values.modelChains[LiveModelChainKind.SUMMARY]).toEqual(CONFIG.summaryModelChain);
    expect(values.modelChains[LiveModelChainKind.VISION]).toEqual(CONFIG.visionModelChain);
    expect(values.modelChains[LiveModelChainKind.COUNCIL]).toEqual(council);
    values.modelChains[LiveModelChainKind.SUMMARY] = [ollama, ...CONFIG.summaryModelChain];
    const config = liveFormValuesToPolicy(values, CONFIG).config;
    expect(config?.summaryModelChain).toEqual([ollama, ...CONFIG.summaryModelChain]);
    expect(config?.visionModelChain).toEqual(CONFIG.visionModelChain);
    expect(config?.councilModelChain).toEqual(council);
  });

  it('gives a version saved before the council the one default agent', () => {
    const values = livePolicyToFormValues(CONFIG);
    expect(values.modelChains[LiveModelChainKind.COUNCIL]).toEqual(LIVE_COUNCIL_DEFAULT_CHAIN);
    expect(liveFormValuesToPolicy(values, CONFIG).config?.councilModelChain).toEqual(
      LIVE_COUNCIL_DEFAULT_CHAIN,
    );
  });

  it('names a chain outside its limits: main 1..5, vision 1..5, council 1..3', () => {
    const cases: Array<[LiveModelChainKind, number]> = [
      [LiveModelChainKind.SUMMARY, 0],
      [LiveModelChainKind.SUMMARY, 6],
      [LiveModelChainKind.VISION, 0],
      [LiveModelChainKind.COUNCIL, 0],
      [LiveModelChainKind.COUNCIL, 4],
    ];
    for (const [kind, length] of cases) {
      const values = livePolicyToFormValues(CONFIG);
      values.modelChains[kind] = Array.from({ length }, () => ollama);
      expect(liveFormValuesToPolicy(values, CONFIG)).toEqual({ config: null, invalidField: kind });
    }
    const atMax = livePolicyToFormValues(CONFIG);
    atMax.modelChains[LiveModelChainKind.SUMMARY] = Array.from({ length: 5 }, () => ollama);
    atMax.modelChains[LiveModelChainKind.COUNCIL] = Array.from({ length: 3 }, () => ollama);
    expect(liveFormValuesToPolicy(atMax, CONFIG).invalidField).toBeNull();
  });
});
