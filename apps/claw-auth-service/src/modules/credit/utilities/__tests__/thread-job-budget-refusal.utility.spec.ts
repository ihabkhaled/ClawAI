import { threadAllowanceRefusal } from '../thread-job-budget-refusal.utility';

const refused = (overrides: Record<string, unknown> = {}) => ({
  allowed: false as const,
  reason: 'FEATURE_TRIAL_EXHAUSTED' as const,
  used: 1,
  limit: 1,
  window: 'LIFETIME',
  ...overrides,
});

const messageOf = (overrides: Record<string, unknown> = {}): string =>
  (threadAllowanceRefusal(refused(overrides)).getResponse() as { message: string }).message;

describe('threadAllowanceRefusal', () => {
  it('names the Thread allowance with used, limit and window', () => {
    expect(threadAllowanceRefusal(refused()).getResponse()).toMatchObject({
      statusCode: 403,
      code: 'THREAD_ALLOWANCE_UNAVAILABLE',
      feature: 'THREAD_GENERATION',
      reason: 'FEATURE_TRIAL_EXHAUSTED',
      used: 1,
      limit: 1,
      window: 'LIFETIME',
    });
  });

  it('never promises that a lifetime allowance renews', () => {
    const message = messageOf();

    expect(message).toContain('allows 1 Thread generation for the life of the account');
    expect(message).toContain('1 is used or held');
    expect(message).toContain('only if the running generation ends or fails on our side');
    expect(message).not.toMatch(/renews|month/u);
  });

  it('says a monthly allowance renews with the UTC month', () => {
    const message = messageOf({ window: 'MONTH', used: 3, limit: 3 });

    expect(message).toContain('allows 3 Thread generations a month, and 3 are used or held');
    expect(message).toContain('first day of the next month (UTC)');
  });

  it.each([
    ['MONTH', 'Your plan allows no Thread generations a month.'],
    ['LIFETIME', 'Your plan allows no Thread generations.'],
  ])('says a %s cap of zero plainly', (window, message) => {
    expect(messageOf({ reason: 'FEATURE_DISABLED', used: 0, limit: 0, window })).toBe(message);
  });

  it('never names research, Judge or Critic', () => {
    for (const window of ['MONTH', 'LIFETIME']) {
      expect(messageOf({ window })).not.toMatch(/research|judge|critic/iu);
    }
  });
});
