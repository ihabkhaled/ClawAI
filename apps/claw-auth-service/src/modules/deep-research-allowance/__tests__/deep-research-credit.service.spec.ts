import { vi } from 'vitest';
import { PaygSurface } from '@claw/shared-types';

import { PaygRejectionException } from '../../../common/errors';
import { DeepResearchCreditService } from '../services/deep-research-credit.service';

function build(options: { metering?: boolean; available?: bigint; debited?: number } = {}) {
  const reservations = {
    reserve: vi.fn().mockResolvedValue({ metered: true, reservationId: 'res-1' }),
    finalize: vi.fn().mockResolvedValue({ settled: true }),
  };
  const grants = {
    ensureCurrentPeriod: vi.fn().mockResolvedValue({ availableMicroUsd: options.available ?? 0n }),
  };
  const refunds = {
    refund: vi.fn().mockResolvedValue({ pending: false, refundedMicroUsd: 1_000_000 }),
  };
  const debits = {
    debits: vi
      .fn()
      .mockResolvedValue({ items: [{ key: 'job', debitedMicroUsd: options.debited ?? 0 }] }),
  };
  const settings = {
    isEnabled: vi.fn().mockResolvedValue(options.metering ?? true),
    get: vi.fn().mockResolvedValue(null),
  };
  const service = new DeepResearchCreditService(
    reservations as never,
    grants as never,
    refunds as never,
    debits as never,
    settings as never,
  );
  return { service, reservations, grants, refunds, debits, settings };
}

const charge = {
  userId: 'u1',
  creditRequestId: 'dr:adm-1',
  priceMicroUsd: 1_000_000n,
  since: new Date(),
};

describe('DeepResearchCreditService', () => {
  it('reads no credit while metering is off', async () => {
    const h = build({ metering: false, available: 9_000_000n });

    expect(await h.service.availableMicroUsd('u1')).toBe(0n);
    expect(h.grants.ensureCurrentPeriod).not.toHaveBeenCalled();
  });

  it('reads the spendable balance as BigInt and never a negative one', async () => {
    expect(await build({ available: 2_500_000n }).service.availableMicroUsd('u1')).toBe(2_500_000n);
    expect(await build({ available: -5n }).service.availableMicroUsd('u1')).toBe(0n);
  });

  it('charges at start: reserves and settles the fixed price in one call, so no hold stays open', async () => {
    const h = build();

    expect(await h.service.charge(charge)).toBe(1_000_000n);

    expect(h.reservations.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        surface: PaygSurface.DEEP_RESEARCH,
        fixedCostMicroUsd: 1_000_000,
        requestId: 'dr:adm-1',
        promptTokens: 0,
        requestedMaxOutputTokens: 0,
      }),
    );
    expect(h.reservations.finalize).toHaveBeenCalledWith(
      expect.objectContaining({ reservationId: 'res-1', fixedCostMicroUsd: 1_000_000 }),
    );
    const order = [
      h.reservations.reserve.mock.invocationCallOrder[0],
      h.reservations.finalize.mock.invocationCallOrder[0],
    ];
    expect(order[0]).toBeLessThan(order[1] ?? 0);
  });

  it('does not move money again for a charge the ledger already shows', async () => {
    const h = build({ debited: 1_000_000 });

    expect(await h.service.charge(charge)).toBe(1_000_000n);
    expect(h.reservations.reserve).not.toHaveBeenCalled();
  });

  it('answers null when the wallet cannot pay, when metering is off, and when settling did not apply', async () => {
    const poor = build();
    poor.reservations.reserve.mockRejectedValue(
      new PaygRejectionException('PAYG_CREDIT_EXHAUSTED', 0, 1),
    );
    expect(await poor.service.charge(charge)).toBeNull();

    const unmetered = build();
    unmetered.reservations.reserve.mockResolvedValue({
      metered: false,
      reason: 'METERING_DISABLED',
    });
    expect(await unmetered.service.charge(charge)).toBeNull();

    const unsettled = build();
    unsettled.reservations.finalize.mockResolvedValue({ settled: false });
    expect(await unsettled.service.charge(charge)).toBeNull();
  });

  it('lets an unexpected failure through instead of calling it a refusal', async () => {
    const h = build();
    h.reservations.reserve.mockRejectedValue(new Error('database down'));

    await expect(h.service.charge(charge)).rejects.toThrow('database down');
  });

  it('refunds through the existing job-refund path, scoped to the one credit request id', async () => {
    const h = build();
    const since = new Date('2026-12-20T00:00:00Z');

    const result = await h.service.refund({ userId: 'u1', creditRequestId: 'dr:adm-1', since });

    expect(result).toEqual({ pending: false, refundedMicroUsd: 1_000_000n });
    expect(h.refunds.refund).toHaveBeenCalledWith({
      userId: 'u1',
      since,
      requestIds: ['dr:adm-1'],
    });
  });

  it('returns the unused part of a bought budget under its own ledger kind, and a failed job under the failure kind', async () => {
    const h = build();
    const since = new Date('2026-12-20T00:00:00Z');

    await h.service.refundUnused({
      userId: 'u1',
      creditRequestIds: ['dr:adm-2', 'dr:adm-2:x1'],
      batchKey: 'dr-settle:adm-2:0',
      since,
      keepMicroUsd: 300_000n,
    });
    await h.service.refund({ userId: 'u1', creditRequestId: 'dr:adm-3', since });

    expect(h.refunds.refund).toHaveBeenNthCalledWith(1, {
      userId: 'u1',
      since,
      requestIds: ['dr:adm-2', 'dr:adm-2:x1'],
      keepMicroUsd: 300_000n,
      batchKey: 'dr-settle:adm-2:0',
      kind: 'BUDGET_REFUND',
    });
    expect(h.refunds.refund.mock.calls[1]?.[0]).not.toHaveProperty('kind');
  });

  it('reads the refund that a parallel release landed instead of failing with the unique key', async () => {
    const h = build();
    h.refunds.refund
      .mockRejectedValueOnce(Object.assign(new Error('unique'), { sqlState: '23505' }))
      .mockResolvedValueOnce({ pending: false, refundedMicroUsd: 1_000_000 });

    const result = await h.service.refund({
      userId: 'u1',
      creditRequestId: 'dr:adm-1',
      since: new Date(),
    });

    expect(result).toEqual({ pending: false, refundedMicroUsd: 1_000_000n });
    expect(h.refunds.refund).toHaveBeenCalledTimes(2);
  });

  it('lets any other refund failure through, and gives up if the second read fails too', async () => {
    const down = build();
    down.refunds.refund.mockRejectedValue(new Error('database down'));
    await expect(
      down.service.refund({ userId: 'u1', creditRequestId: 'dr:adm-1', since: new Date() }),
    ).rejects.toThrow('database down');
    expect(down.refunds.refund).toHaveBeenCalledTimes(1);

    const twice = build();
    twice.refunds.refund.mockRejectedValue(
      Object.assign(new Error('unique'), { sqlState: '23505' }),
    );
    await expect(
      twice.service.refund({ userId: 'u1', creditRequestId: 'dr:adm-1', since: new Date() }),
    ).rejects.toThrow('unique');
  });
});
