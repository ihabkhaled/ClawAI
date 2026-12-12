import { type Mock, vi } from 'vitest';
import { QuotaService } from '../quota.service';
import { finalizeQuotaSchema } from '../../dto/quota.dto';
import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { type TokenLedgerRepository } from '../../repositories/token-ledger.repository';
import { type WeightedUsageRepository } from '../../repositories/weighted-usage.repository';
import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { type FinalizeInput } from '../../types/quota.types';

/**
 * One usage row per metered call (shared-meter plan M1.4).
 *
 * Measured on the local stack on 2026-11-30: every metered call wrote two
 * FINALIZED weighted_usage_records rows, the credit hold's own and then quota
 * finalize's attribution row, so admin statistics counted requests and tokens
 * twice.
 */
describe('QuotaService.finalize and the credit hold row', () => {
  let service: QuotaService;
  let client: { incrby: Mock; decrby: Mock; expire: Mock; eval: Mock };
  let ledger: { addUsage: Mock };
  let weighted: { recordSettledUsage: Mock; countSettledHolds: Mock };

  const input = (overrides: Partial<FinalizeInput> = {}): FinalizeInput => ({
    userId: 'u1',
    planId: null,
    reservationId: '',
    estimate: 0,
    actualTotalTokens: 2_864,
    inputTokens: 2_800,
    outputTokens: 64,
    provider: 'GEMINI',
    model: 'gemini-2.5-flash',
    ...overrides,
  });

  const expectCounted = (): void => {
    // Day, week and month counters, and the daily ledger, move either way.
    expect(client.incrby).toHaveBeenCalledTimes(3);
    expect(client.incrby.mock.calls.map((call) => call[1])).toEqual([2_864, 2_864, 2_864]);
    expect(ledger.addUsage).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', totalTokens: 2_864 }),
    );
  };

  beforeEach(() => {
    client = {
      incrby: vi.fn().mockResolvedValue(10_000),
      decrby: vi.fn(),
      expire: vi.fn(),
      eval: vi.fn(),
    };
    ledger = { addUsage: vi.fn() };
    weighted = { recordSettledUsage: vi.fn(), countSettledHolds: vi.fn().mockResolvedValue(1) };
    service = new QuotaService(
      { getClient: () => client } as unknown as RedisService,
      ledger as unknown as TokenLedgerRepository,
      weighted as unknown as WeightedUsageRepository,
      createDefaultSettingsReader(),
    );
  });

  it('writes no second row when the settled credit hold already recorded the call', async () => {
    await service.finalize(input({ settledReservationIds: ['hold-1'] }));

    expect(weighted.countSettledHolds).toHaveBeenCalledWith('u1', ['hold-1']);
    expect(weighted.recordSettledUsage).not.toHaveBeenCalled();
    expectCounted();
  });

  it('keeps the row for an unmetered call (no hold named)', async () => {
    await service.finalize(input());
    await service.finalize(input({ settledReservationIds: [] }));

    expect(weighted.countSettledHolds).not.toHaveBeenCalled();
    expect(weighted.recordSettledUsage).toHaveBeenCalledTimes(2);
  });

  it('keeps the row when a named hold is not a settled hold of this user', async () => {
    // A finalize that failed, a released hold, or another user's id.
    weighted.countSettledHolds.mockResolvedValue(0);

    await service.finalize(input({ settledReservationIds: ['hold-1'] }));

    expect(weighted.recordSettledUsage).toHaveBeenCalledTimes(1);
    expectCounted();
  });

  it('needs every named hold of a multi-turn call to have settled', async () => {
    weighted.countSettledHolds.mockResolvedValue(1);

    await service.finalize(input({ settledReservationIds: ['hold-1', 'hold-2'] }));

    expect(weighted.recordSettledUsage).toHaveBeenCalledTimes(1);
  });

  it('counts a repeated id once, so it cannot stand in for a missing hold', async () => {
    weighted.countSettledHolds.mockResolvedValue(1);

    await service.finalize(input({ settledReservationIds: ['hold-1', 'hold-1'] }));

    expect(weighted.countSettledHolds).toHaveBeenCalledWith('u1', ['hold-1']);
    expect(weighted.recordSettledUsage).not.toHaveBeenCalled();
  });

  it('keeps the row when the check cannot be made: a call is never lost', async () => {
    weighted.countSettledHolds.mockRejectedValue(new Error('db down'));

    await expect(
      service.finalize(input({ settledReservationIds: ['hold-1'] })),
    ).resolves.toBeUndefined();

    expect(weighted.recordSettledUsage).toHaveBeenCalledTimes(1);
    expectCounted();
  });
});

describe('finalizeQuotaSchema settledReservationIds', () => {
  const body = {
    userId: 'u1',
    estimatedTokens: 0,
    inputTokens: 1,
    outputTokens: 1,
    provider: 'GEMINI',
    model: 'gemini-2.5-flash',
  };

  it('still accepts the body an older chat-service sends', () => {
    expect(finalizeQuotaSchema.safeParse(body).success).toBe(true);
  });

  it('carries the named holds through', () => {
    expect(finalizeQuotaSchema.parse({ ...body, settledReservationIds: ['hold-1'] })).toMatchObject(
      { settledReservationIds: ['hold-1'] },
    );
  });

  it('bounds the list and each id', () => {
    const tooMany = Array.from({ length: 129 }, (_value, index) => `hold-${String(index)}`);
    expect(finalizeQuotaSchema.safeParse({ ...body, settledReservationIds: tooMany }).success).toBe(
      false,
    );
    expect(
      finalizeQuotaSchema.safeParse({ ...body, settledReservationIds: ['x'.repeat(65)] }).success,
    ).toBe(false);
    expect(finalizeQuotaSchema.safeParse({ ...body, settledReservationIds: [''] }).success).toBe(
      false,
    );
  });
});
