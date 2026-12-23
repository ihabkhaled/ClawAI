import { type Mock, vi } from 'vitest';
import { QuotaWindow } from '@claw/shared-types';
import { QuotaService } from '../quota.service';
import { GIVE_BACK_TOKENS_LUA, tokenRefundMarkerKey } from '../../constants/quota-redis.constants';
import { quotaWindowKey } from '../../constants/quota.constants';
import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { type TokenLedgerRepository } from '../../repositories/token-ledger.repository';
import { type WeightedUsageRepository } from '../../repositories/weighted-usage.repository';
import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { type FinalizeInput } from '../../types/quota.types';

/** The model calls of a file try are kept by name, so the tokens of a failed try can be given back (ADR-319). */
describe('QuotaService: calls of a file try', () => {
  let service: QuotaService;
  let client: { incrby: Mock; decrby: Mock; expire: Mock; eval: Mock };
  let ledger: { addUsage: Mock };
  const input = (overrides: Partial<FinalizeInput> = {}): FinalizeInput => ({
    userId: 'u1',
    planId: null,
    reservationId: '',
    estimate: 0,
    actualTotalTokens: 1_069,
    inputTokens: 1_000,
    outputTokens: 69,
    provider: 'GEMINI',
    model: 'gemini-2.5-flash',
    ...overrides,
  });

  beforeEach(() => {
    client = {
      incrby: vi.fn().mockResolvedValue(10_000),
      decrby: vi.fn(),
      expire: vi.fn(),
      eval: vi.fn(),
    };
    ledger = { addUsage: vi.fn() };
    service = new QuotaService(
      { getClient: () => client } as unknown as RedisService,
      ledger as unknown as TokenLedgerRepository,
      {
        recordSettledUsage: vi.fn(),
        countSettledHolds: vi.fn(),
      } as unknown as WeightedUsageRepository,
      createDefaultSettingsReader(),
    );
  });

  it('records the call under its charge id with the periods it was counted in', async () => {
    await service.finalize(input({ chargeId: 'filetry:m1:0:w1' }));

    expect(ledger.addUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        totalTokens: 1_069,
        charge: {
          chargeId: 'filetry:m1:0:w1',
          dayKey: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u),
          weekKey: expect.any(String),
          monthKey: expect.stringMatching(/^\d{4}-\d{2}$/u),
        },
      }),
    );
  });

  it('keeps no charge record for an ordinary call', async () => {
    await service.finalize(input());

    expect(ledger.addUsage.mock.calls[0]?.[0]).not.toHaveProperty('charge');
  });

  it('gives a charge back with its marker and the three counters of the periods it was counted in', async () => {
    client.eval.mockResolvedValue(1);
    const charge = {
      id: 'row-1',
      userId: 'u1',
      totalTokens: 1_069,
      dayKey: '2026-12-23',
      weekKey: '2026-W52',
      monthKey: '2026-12',
    };

    await expect(service.giveBackToWindows(charge)).resolves.toBe(true);

    const call = client.eval.mock.calls[0] ?? [];
    expect(call[0]).toBe(GIVE_BACK_TOKENS_LUA);
    expect(call.slice(1, 6)).toEqual([
      4,
      tokenRefundMarkerKey('row-1'),
      quotaWindowKey('u1', QuotaWindow.DAY, '2026-12-23'),
      quotaWindowKey('u1', QuotaWindow.WEEK, '2026-W52'),
      quotaWindowKey('u1', QuotaWindow.MONTH, '2026-12'),
    ]);
    expect(call[6]).toBe(1_069);
  });

  it('reports a charge that was already given back as not moved', async () => {
    client.eval.mockResolvedValue(0);

    await expect(
      service.giveBackToWindows({
        id: 'row-1',
        userId: 'u1',
        totalTokens: 5,
        dayKey: 'd',
        weekKey: 'w',
        monthKey: 'm',
      }),
    ).resolves.toBe(false);
  });
});
