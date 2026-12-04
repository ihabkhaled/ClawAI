import { LIVE_COUNCIL_DEFAULT_AGENT } from '../../constants/live-policy.constants';
import { livePolicySchema } from '../live-policy.schema';

const gemini = { connector: 'GEMINI', model: 'gemini-3.1-flash-lite', style: 'OPENAI_COMPAT' };
const ollama = { connector: 'OLLAMA', model: 'gemma4:31b', style: 'OLLAMA' };

const base = {
  featureEnabled: true,
  killSwitch: false,
  plans: {},
  defaultPlan: { freeSecondsPerMonth: 0, paidMicroUsdPerMinute: 20_000 },
  visionBilling: 'ACTUAL_COST',
  graceSeconds: 60,
  maxActiveStreams: 20,
  maxSessionsPerUser: 3,
  sessionsPerUserPerHour: 30,
  dailyBudgetMicroUsd: 20_000_000,
  budgetSoftStopPercent: 80,
  summaryModelChain: [ollama, gemini],
  visionModelChain: [gemini],
};

describe('livePolicySchema model chains', () => {
  it.each([1, 2, 3])('accepts %i council agents', (count) => {
    const councilModelChain = Array.from({ length: count }, () => gemini);
    const parsed = livePolicySchema.safeParse({ ...base, councilModelChain });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.councilModelChain).toHaveLength(count);
  });

  it.each([0, 4])('refuses %i council agents', (count) => {
    const councilModelChain = Array.from({ length: count }, () => gemini);
    expect(livePolicySchema.safeParse({ ...base, councilModelChain }).success).toBe(false);
  });

  it('gives a version saved before the council one default agent', () => {
    const parsed = livePolicySchema.parse(base);
    expect(parsed.councilModelChain).toEqual([LIVE_COUNCIL_DEFAULT_AGENT]);
  });

  it('keeps the main and vision chains at 1..5 models', () => {
    const six = Array.from({ length: 6 }, () => ollama);
    expect(livePolicySchema.safeParse({ ...base, summaryModelChain: [] }).success).toBe(false);
    expect(livePolicySchema.safeParse({ ...base, visionModelChain: [] }).success).toBe(false);
    expect(livePolicySchema.safeParse({ ...base, summaryModelChain: six }).success).toBe(false);
    const five = six.slice(1);
    expect(livePolicySchema.safeParse({ ...base, summaryModelChain: five }).success).toBe(true);
  });

  it('refuses a style the model client cannot call', () => {
    const bad = [{ ...gemini, style: 'ANTHROPIC' }];
    expect(livePolicySchema.safeParse({ ...base, councilModelChain: bad }).success).toBe(false);
  });
});

describe('livePolicySchema per-plan limits and the Twitch client id (2026-11-30)', () => {
  const row = { freeSecondsPerMonth: 1800, paidMicroUsdPerMinute: 20_000 };

  it('keeps a version saved before the limits exactly as it was', () => {
    const parsed = livePolicySchema.parse({ ...base, plans: { free: row } });
    expect(parsed.plans['free']).toEqual(row);
    expect(parsed).not.toHaveProperty('twitchClientId');
  });

  it('keeps a plan row’s recorded video length and concurrent sessions', () => {
    const limits = { recordedVideoMaxSeconds: 600, maxConcurrentSessions: 5 };
    const parsed = livePolicySchema.parse({ ...base, plans: { pro: { ...row, ...limits } } });
    expect(parsed.plans['pro']).toEqual({ ...row, ...limits });
  });

  it.each([
    { recordedVideoMaxSeconds: -1 },
    { recordedVideoMaxSeconds: 43_201 },
    { recordedVideoMaxSeconds: 1.5 },
    { maxConcurrentSessions: 0 },
    { maxConcurrentSessions: 101 },
  ])('refuses the plan limit %o', (limit) => {
    const plans = { pro: { ...row, ...limit } };
    expect(livePolicySchema.safeParse({ ...base, plans }).success).toBe(false);
  });

  it.each(['', 'kimne78kx3ncx6brgo4mv6wki5h1ko'])('accepts the Twitch client id %o', (id) => {
    expect(livePolicySchema.parse({ ...base, twitchClientId: id }).twitchClientId).toBe(id);
  });

  it.each(['abc def', 'abc\r\nx-injected: 1', 'a'.repeat(65)])(
    'refuses the Twitch client id %o, which would not be a safe header value',
    (id) => {
      expect(livePolicySchema.safeParse({ ...base, twitchClientId: id }).success).toBe(false);
    },
  );
});

describe('chatMediaLinksEnabled (ADR-271)', () => {
  it('keeps the switch off through a parse, and adds nothing to a version without it', () => {
    expect(livePolicySchema.parse({ ...base, chatMediaLinksEnabled: false })).toHaveProperty(
      'chatMediaLinksEnabled',
      false,
    );
    expect(livePolicySchema.parse(base)).not.toHaveProperty('chatMediaLinksEnabled');
    expect(livePolicySchema.safeParse({ ...base, chatMediaLinksEnabled: 'no' }).success).toBe(
      false,
    );
  });
});
