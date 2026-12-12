import { type Mock, vi } from 'vitest';
import { QuotaWindow } from '@claw/shared-types';
import { QuotaService } from '../quota.service';
import { authSettingsRegistry } from '../../../tunable-settings/settings/auth.settings';
import {
  createDefaultSettingsReader,
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { type TokenLedgerRepository } from '../../repositories/token-ledger.repository';
import { type WeightedUsageRepository } from '../../repositories/weighted-usage.repository';
import { type QuotaLimits, type WeightedReservationInput } from '../../types/quota.types';

const makeRedisClient = () => ({
  incrby: vi.fn(),
  decrby: vi.fn(),
  expire: vi.fn(),
  eval: vi.fn(),
});

const makeReservationInput = (
  overrides: Partial<WeightedReservationInput> = {},
): WeightedReservationInput => ({
  userId: 'u1',
  planId: 'p1',
  requestId: 'req-1',
  provider: 'OPENAI',
  model: 'gpt-4o',
  workflow: 'chat',
  estimatedWeightedTokens: 1000,
  estimatedCostMicroUsd: 1000n,
  chatsDelta: 0,
  messagesDelta: 1,
  concurrencyDelta: 1,
  billingPeriodKey: null,
  isPayg: false,
  creditGrantMicroUsd: 0n,
  creditPurchasedMicroUsd: 0n,
  ...overrides,
});

const makeLimits = (overrides: Partial<QuotaLimits> = {}): QuotaLimits => ({
  dailyWeightedTokens: 50_000,
  weeklyWeightedTokens: 250_000,
  monthlyWeightedTokens: 750_000,
  monthlyProviderCostMicroUsd: 750_000n,
  maxConcurrentRequests: 3,
  dailyChats: 10,
  dailyMessages: 100,
  // Unlimited for a non-PAYG reservation: the credit windows are skipped by the
  // script's `amounts[i] > 0` guard, so they cost nothing to carry.
  creditGrantMicroUsd: null,
  creditPurchasedMicroUsd: null,
  ...overrides,
});

/**
 * The ADJUST argv, located by reading the key count out of the call rather than
 * by counting from the left.
 *
 * `eval(script, numKeys, ...keys, ...argv)`. A literal offset here silently
 * points at a KEY the moment a window is added, which is exactly what happened
 * when PAYG credit took the script from seven windows to nine.
 */
function adjustArgv(call: unknown[]): string[] {
  const numKeys = Number(call[1]);
  return call.slice(2 + numKeys) as string[];
}

describe('QuotaService', () => {
  let service: QuotaService;
  let client: ReturnType<typeof makeRedisClient>;
  let redis: { get: Mock; getClient: Mock };
  let ledger: { addUsage: Mock; findForDay: Mock };
  let weighted: {
    createReservation: Mock;
    recordSettledUsage: Mock;
    findByReservationId: Mock;
    finalize: Mock;
    markReleased: Mock;
  };

  beforeEach(() => {
    client = makeRedisClient();
    redis = { get: vi.fn(), getClient: vi.fn().mockReturnValue(client) };
    ledger = { addUsage: vi.fn(), findForDay: vi.fn() };
    weighted = {
      createReservation: vi.fn(),
      recordSettledUsage: vi.fn(),
      findByReservationId: vi.fn(),
      finalize: vi.fn(),
      markReleased: vi.fn(),
    };
    service = new QuotaService(
      redis as unknown as RedisService,
      ledger as unknown as TokenLedgerRepository,
      weighted as unknown as WeightedUsageRepository,
      createDefaultSettingsReader(),
    );
  });

  it('reserve succeeds when under the daily limit', async () => {
    client.incrby.mockResolvedValue(500);
    const res = await service.reserve('u1', 10000, 500);
    expect(res.ok).toBe(true);
    expect(client.decrby).not.toHaveBeenCalled();
  });

  it('sets TTL on the first write of the day', async () => {
    client.incrby.mockResolvedValue(500); // total === estimate → first write
    await service.reserve('u1', 10000, 500);
    expect(client.expire).toHaveBeenCalled();
  });

  it('reserve over the limit releases (decrby) and rejects', async () => {
    client.incrby.mockResolvedValue(10500); // over 10000
    const res = await service.reserve('u1', 10000, 1000);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('QUOTA_EXCEEDED');
      expect(res.snapshot.used).toBe(9500);
      expect(res.snapshot.remaining).toBe(500);
    }
    expect(client.decrby).toHaveBeenCalledWith(expect.any(String), 1000);
  });

  it('finalize adjusts the counter up when actual exceeds estimate and writes the ledger', async () => {
    await service.finalize({
      userId: 'u1',
      planId: 'p1',
      reservationId: 'r',
      estimate: 500,
      actualTotalTokens: 800,
      inputTokens: 300,
      outputTokens: 500,
      provider: 'OPENAI',
      model: 'gpt-4o',
    });
    expect(client.incrby).toHaveBeenCalledWith(expect.any(String), 300);
    expect(ledger.addUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        totalTokens: 800,
        inputTokens: 300,
        outputTokens: 500,
      }),
    );
  });

  it('finalize records an attribution row so the usage breakdown is not empty', async () => {
    await service.finalize({
      userId: 'u1',
      planId: 'p1',
      reservationId: '',
      estimate: 500,
      actualTotalTokens: 800,
      inputTokens: 300,
      outputTokens: 500,
      provider: 'OPENAI',
      model: 'gpt-4o',
    });
    expect(weighted.recordSettledUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        planId: 'p1',
        provider: 'OPENAI',
        model: 'gpt-4o',
        rawInputTokens: 300,
        rawOutputTokens: 500,
        weightedTokens: 800,
      }),
    );
  });

  it('finalize still succeeds when the attribution row cannot be written', async () => {
    weighted.recordSettledUsage.mockRejectedValue(new Error('db down'));
    await expect(
      service.finalize({
        userId: 'u1',
        planId: null,
        reservationId: '',
        estimate: 10,
        actualTotalTokens: 10,
        inputTokens: 5,
        outputTokens: 5,
        provider: 'OPENAI',
        model: 'gpt-4o',
      }),
    ).resolves.toBeUndefined();
    expect(ledger.addUsage).toHaveBeenCalled();
  });

  it('finalize adjusts the counter down when actual is below estimate', async () => {
    await service.finalize({
      userId: 'u1',
      planId: null,
      reservationId: 'r',
      estimate: 1000,
      actualTotalTokens: 400,
      inputTokens: 200,
      outputTokens: 200,
      provider: 'OPENAI',
      model: 'gpt-4o',
    });
    expect(client.decrby).toHaveBeenCalledWith(expect.any(String), 600);
  });

  it('release decrements the reserved estimate', async () => {
    await service.release('u1', 750);
    expect(client.decrby).toHaveBeenCalledWith(expect.any(String), 750);
  });

  it('getSnapshot computes remaining from the Redis counter', async () => {
    redis.get.mockResolvedValue('3000');
    const snap = await service.getSnapshot('u1', { daily: 10000, weekly: null, monthly: null });
    expect(snap.dailyLimit).toBe(10000);
    expect(snap.used).toBe(3000);
    expect(snap.remaining).toBe(7000);
  });

  it('getSnapshot reports every enforced window with its own limit', async () => {
    redis.get.mockResolvedValue('3000');
    const snap = await service.getSnapshot('u1', { daily: 10000, weekly: 40000, monthly: 120000 });
    expect(snap.windows).toEqual([
      { window: QuotaWindow.DAY, limit: 10000, used: 3000 },
      { window: QuotaWindow.WEEK, limit: 40000, used: 3000 },
      { window: QuotaWindow.MONTH, limit: 120000, used: 3000 },
    ]);
  });

  it('finalize moves the week and month counters too, not only the day', async () => {
    client.incrby.mockResolvedValue(500);
    await service.finalize({
      userId: 'u1',
      planId: null,
      reservationId: '',
      estimate: 0,
      actualTotalTokens: 500,
      inputTokens: 200,
      outputTokens: 300,
      provider: 'openai',
      model: 'gpt-4',
    });
    const keys = client.incrby.mock.calls.map((call: unknown[]) => String(call[0]));
    expect(keys.some((k: string) => k.includes(':week:'))).toBe(true);
    expect(keys.some((k: string) => k.includes(':month:'))).toBe(true);
  });

  describe('weighted multi-window reservation', () => {
    // ARGV 15 is the concurrency slot lifetime and ARGV 20 the credit hold lifetime; the
    // offset comes from the key count, never a literal index.
    const reserveArgv = (): string[] => {
      const call = client.eval.mock.calls[0] as unknown[];
      return call.slice(2 + Number(call[1])) as string[];
    };

    it('sends the lifetimes stored in the settings registry to the script', async () => {
      const { creditHoldTtlSeconds, concurrencySlotTtlSeconds } = authSettingsRegistry.settings;
      const reader = await createLoadedSettingsReader(async () => [
        storedRow(creditHoldTtlSeconds.key, '3000'),
        storedRow(concurrencySlotTtlSeconds.key, '7200'),
      ]);
      service = new QuotaService(
        redis as unknown as RedisService,
        ledger as unknown as TokenLedgerRepository,
        weighted as unknown as WeightedUsageRepository,
        reader,
      );
      client.eval.mockResolvedValue([1, '', '0', '0']);
      await service.reserveWeighted(makeReservationInput(), makeLimits());
      expect(reserveArgv()[14]).toBe('7200');
      expect(reserveArgv()[19]).toBe('3000');
    });

    it('uses the defaults 3600 and 1800 when nothing is stored', async () => {
      client.eval.mockResolvedValue([1, '', '0', '0']);
      await service.reserveWeighted(makeReservationInput(), makeLimits());
      expect(reserveArgv()[14]).toBe('3600');
      expect(reserveArgv()[19]).toBe('1800');
    });

    it('reserves when every window has room and records the durable row', async () => {
      client.eval.mockResolvedValue([1, '', '0', '0']);
      const result = await service.reserveWeighted(makeReservationInput(), makeLimits());
      expect(result.ok).toBe(true);
      expect(weighted.createReservation).toHaveBeenCalledTimes(1);
    });

    it('passes all nine window keys to a single atomic script', async () => {
      client.eval.mockResolvedValue([1, '', '0', '0']);
      await service.reserveWeighted(makeReservationInput(), makeLimits());
      // Second eval arg is the key count: day, week, month, cost, concurrency,
      // chats, messages, creditGrantHolds, creditPurchasedHolds — checked
      // together or the check is not atomic. The two credit windows are part of
      // the SAME script (ADR-080); a parallel reservation could admit a request
      // the other one refused.
      expect(client.eval).toHaveBeenCalledWith(
        expect.any(String),
        9,
        ...Array(9 + 21).fill(expect.anything()),
      );
    });

    it('rejects with the window that ran out and does not write a ledger row', async () => {
      client.eval.mockResolvedValue([0, 'WEEK', '250000', '250000']);
      const result = await service.reserveWeighted(makeReservationInput(), makeLimits());
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.window).toBe('WEEK');
        expect(result.limit).toBe(250_000);
      }
      expect(weighted.createReservation).not.toHaveBeenCalled();
    });

    it('rejects on the provider-cost ceiling', async () => {
      client.eval.mockResolvedValue([0, 'PROVIDER_COST', '750000', '750000']);
      const result = await service.reserveWeighted(makeReservationInput(), makeLimits());
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.window).toBe('PROVIDER_COST');
      }
    });

    it('fails CLOSED when the Lua reply is unrecognisable', async () => {
      client.eval.mockResolvedValue('unexpected');
      const result = await service.reserveWeighted(makeReservationInput(), makeLimits());
      expect(result.ok).toBe(false);
    });

    it('gives the quota back when the durable write fails', async () => {
      client.eval.mockResolvedValue([1, '', '0', '0']);
      weighted.createReservation.mockRejectedValue(new Error('db down'));
      await expect(service.reserveWeighted(makeReservationInput(), makeLimits())).rejects.toThrow(
        'db down',
      );
      // Reserve script + compensating adjust script.
      expect(client.eval).toHaveBeenCalledTimes(2);
    });

    it('finalize charges the overrun when actual exceeds the estimate', async () => {
      weighted.findByReservationId.mockResolvedValue({
        userId: 'u1',
        weightedTokens: 1000,
        estimatedCostMicroUsd: 1000n,
        dayKey: '2026-07-25',
        weekKey: '2026-W30',
        monthKey: '2026-07',
      });
      client.eval.mockResolvedValue(1);
      await service.finalizeWeighted({
        reservationId: 'r1',
        rawInputTokens: 10,
        rawCachedTokens: 0,
        rawReasoningTokens: 0,
        rawOutputTokens: 20,
        toolCallCount: 0,
        actualWeightedTokens: 1500,
        actualCostMicroUsd: 1500n,
      });
      const argv = adjustArgv(client.eval.mock.calls[0] as unknown[]);
      expect(argv.slice(0, 3)).toEqual(['500', '500', '500']);
      expect(weighted.finalize).toHaveBeenCalled();
    });

    it('finalize refunds the unused remainder when actual is below the estimate', async () => {
      weighted.findByReservationId.mockResolvedValue({
        userId: 'u1',
        weightedTokens: 1000,
        estimatedCostMicroUsd: 1000n,
        dayKey: '2026-07-25',
        weekKey: '2026-W30',
        monthKey: '2026-07',
      });
      client.eval.mockResolvedValue(1);
      await service.finalizeWeighted({
        reservationId: 'r1',
        rawInputTokens: 5,
        rawCachedTokens: 0,
        rawReasoningTokens: 0,
        rawOutputTokens: 5,
        toolCallCount: 0,
        actualWeightedTokens: 400,
        actualCostMicroUsd: 400n,
      });
      const argv = adjustArgv(client.eval.mock.calls[0] as unknown[]);
      expect(argv.slice(0, 3)).toEqual(['-600', '-600', '-600']);
    });

    it('finalize always frees the concurrency slot', async () => {
      weighted.findByReservationId.mockResolvedValue({
        userId: 'u1',
        weightedTokens: 100,
        estimatedCostMicroUsd: 100n,
        dayKey: '2026-07-25',
        weekKey: '2026-W30',
        monthKey: '2026-07',
      });
      client.eval.mockResolvedValue(1);
      await service.finalizeWeighted({
        reservationId: 'r1',
        rawInputTokens: 1,
        rawCachedTokens: 0,
        rawReasoningTokens: 0,
        rawOutputTokens: 1,
        toolCallCount: 0,
        actualWeightedTokens: 100,
        actualCostMicroUsd: 100n,
      });
      const argv = adjustArgv(client.eval.mock.calls[0] as unknown[]);
      // Concurrency is the fifth signed delta the adjust script takes.
      expect(argv[4]).toBe('-1');
    });

    it('release gives back the full reservation and marks the row RELEASED', async () => {
      weighted.findByReservationId.mockResolvedValue({
        userId: 'u1',
        weightedTokens: 900,
        estimatedCostMicroUsd: 900n,
        dayKey: '2026-07-25',
        weekKey: '2026-W30',
        monthKey: '2026-07',
      });
      client.eval.mockResolvedValue(1);
      await service.releaseWeighted('r1');
      const argv = adjustArgv(client.eval.mock.calls[0] as unknown[]);
      expect(argv.slice(0, 3)).toEqual(['-900', '-900', '-900']);
      expect(weighted.markReleased).toHaveBeenCalledWith('r1');
    });

    it('release of an unknown reservation is a no-op, not a crash', async () => {
      weighted.findByReservationId.mockResolvedValue(null);
      await service.releaseWeighted('missing');
      expect(client.eval).not.toHaveBeenCalled();
      expect(weighted.markReleased).not.toHaveBeenCalled();
    });
  });
});
