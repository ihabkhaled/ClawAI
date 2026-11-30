import { vi } from 'vitest';
import type { EntitlementsAdapter } from '@claw/shared-entitlements';

import { LocalGenerationMeterManager } from '../local-generation-meter.manager';

// Owner decision 2026-11-30: Workspace AI actions count against the user's token limits, the local
// (Ollama) ones too, exactly as a local chat reply does.

const quota = (overrides: Record<string, unknown> = {}) => ({
  dailyLimit: 10_000,
  used: 0,
  remaining: 10_000,
  unlimited: false,
  ...overrides,
});

const adapterWith = (value: unknown) => ({
  getEntitlements: vi.fn().mockResolvedValue(value),
  finalizeQuota: vi.fn().mockResolvedValue(undefined),
});

const REPLY = { content: 'done', totalDurationMs: 5, promptEvalCount: 40, evalCount: 12 };
const INPUT = { userId: 'u1', model: 'gemma3:4b', prompt: 'p'.repeat(400) };

describe('LocalGenerationMeterManager', () => {
  const run = (adapter: ReturnType<typeof adapterWith>, generate = vi.fn(async () => REPLY)) =>
    new LocalGenerationMeterManager(adapter as unknown as EntitlementsAdapter).run(INPUT, generate);

  it('counts the measured tokens of one local call on the user quota', async () => {
    const adapter = adapterWith({ quota: quota() });

    await expect(run(adapter)).resolves.toEqual(REPLY);

    expect(adapter.finalizeQuota).toHaveBeenCalledTimes(1);
    expect(adapter.finalizeQuota).toHaveBeenCalledWith({
      userId: 'u1',
      planId: null,
      estimatedTokens: 0,
      inputTokens: 40,
      outputTokens: 12,
      provider: 'local-ollama',
      model: 'gemma3:4b',
    });
  });

  it('estimates the tokens a runtime did not report, never zero', async () => {
    const adapter = adapterWith({ quota: quota() });

    await run(
      adapter,
      vi.fn(async () => ({ content: 'abcdefgh', totalDurationMs: 1 }) as typeof REPLY),
    );

    expect(adapter.finalizeQuota.mock.calls[0]?.[0]).toMatchObject({
      inputTokens: 100,
      outputTokens: 2,
    });
  });

  it.each([
    ['the day is used up', quota({ used: 10_000 }), 'QUOTA_DAILY_EXCEEDED'],
    ['the prompt alone does not fit', quota({ used: 9_850 }), 'QUOTA_DAILY_EXCEEDED'],
    [
      'the month is the tightest window',
      quota({
        windows: [
          { window: 'DAY', limit: 10_000, used: 0 },
          { window: 'MONTH', limit: 500, used: 450 },
        ],
      }),
      'QUOTA_MONTHLY_EXCEEDED',
    ],
  ])('refuses before generating when %s', async (_label, value, code) => {
    const adapter = adapterWith({ quota: value });
    const generate = vi.fn(async () => REPLY);

    await expect(run(adapter, generate)).rejects.toMatchObject({ code, status: 429 });

    expect(generate).not.toHaveBeenCalled();
    expect(adapter.finalizeQuota).not.toHaveBeenCalled();
  });

  it.each([
    ['unlimited', quota({ unlimited: true, used: 999_999 })],
    ['an administrator', quota({ adminBypass: true, used: 999_999 })],
  ])('lets %s through', async (_label, value) => {
    const adapter = adapterWith({ quota: value });

    await expect(run(adapter)).resolves.toEqual(REPLY);
  });

  it('generates nothing when the allowance cannot be read', async () => {
    const adapter = adapterWith({ quota: quota() });
    adapter.getEntitlements.mockRejectedValue(new Error('auth down'));
    const generate = vi.fn(async () => REPLY);

    await expect(run(adapter, generate)).rejects.toMatchObject({
      code: 'ENTITLEMENTS_UNAVAILABLE',
      status: 503,
    });

    expect(generate).not.toHaveBeenCalled();
  });

  it('counts nothing for a failed call, and never fails an answered one over the record', async () => {
    const adapter = adapterWith({ quota: quota() });
    await expect(
      run(
        adapter,
        vi.fn(async () => {
          throw new Error('runtime down');
        }),
      ),
    ).rejects.toThrow('runtime down');
    expect(adapter.finalizeQuota).not.toHaveBeenCalled();

    adapter.finalizeQuota.mockRejectedValue(new Error('auth down'));
    await expect(run(adapter)).resolves.toEqual(REPLY);
  });
});
