import { describe, expect, it, vi } from 'vitest';
import { PaygSurface } from '@claw/shared-types';

import { type AuthRepository } from '../../../auth/repositories/auth.repository';
import { type WeightedUsageRepository } from '../../../quota/repositories/weighted-usage.repository';
import { CreditPlatformCostService } from '../credit-platform-cost.service';

const NOW = new Date('2026-03-15T12:00:00.000Z');

function setup(
  known: { userId: string; actualCostMicroUsd: bigint } | null = null,
  user: object | null = { id: 'user-1' },
): {
  service: CreditPlatformCostService;
  create: ReturnType<typeof vi.fn>;
} {
  const create = vi.fn().mockResolvedValue(known === null);
  const usage = {
    createPlatformCost: create,
    findPlatformCost: vi.fn().mockResolvedValue(known),
  } as unknown as WeightedUsageRepository;
  const users = { findUserById: vi.fn().mockResolvedValue(user) } as unknown as AuthRepository;
  return { service: new CreditPlatformCostService(usage, users), create };
}

function dto(occurredAt: string): Parameters<CreditPlatformCostService['record']>[0] {
  return {
    userId: 'user-1',
    requestId: 'request-1',
    provider: 'OPENAI',
    model: 'model-1',
    surface: PaygSurface.CHAT,
    costMicroUsd: 21_000,
    occurredAt,
  };
}

describe('CreditPlatformCostService', () => {
  it.each(['2026-02-01T00:00:00.000Z', '2026-03-31T23:59:59.999Z'])(
    'records a cost that occurred at %s',
    async (occurredAt) => {
      const { service, create } = setup();

      await expect(service.record(dto(occurredAt), NOW)).resolves.toEqual({ recorded: true });
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ costMicroUsd: 21_000n, occurredAt: new Date(occurredAt) }),
      );
    },
  );

  it.each(['2026-01-31T23:59:59.999Z', '2026-04-01T00:00:00.000Z'])(
    'refuses a cost that occurred at %s',
    async (occurredAt) => {
      const { service, create } = setup();

      await expect(service.record(dto(occurredAt), NOW)).rejects.toMatchObject({
        code: 'PLATFORM_COST_OUT_OF_PERIOD',
      });
      expect(create).not.toHaveBeenCalled();
    },
  );

  it('answers a true repeat with recorded false', async () => {
    const { service } = setup({ userId: 'user-1', actualCostMicroUsd: 21_000n });
    await expect(service.record(dto('2026-03-15T00:00:00.000Z'), NOW)).resolves.toEqual({
      recorded: false,
    });
  });

  it.each([
    ['another amount', { userId: 'user-1', actualCostMicroUsd: 20_999n }],
    ['another user', { userId: 'user-2', actualCostMicroUsd: 21_000n }],
  ])('refuses a known request id with %s', async (_name, known) => {
    const { service } = setup(known);
    await expect(service.record(dto('2026-03-15T00:00:00.000Z'), NOW)).rejects.toMatchObject({
      code: 'PLATFORM_COST_CONFLICT',
    });
  });

  it('refuses a user that does not exist', async () => {
    const { service, create } = setup(null, null);
    await expect(service.record(dto('2026-03-15T00:00:00.000Z'), NOW)).rejects.toMatchObject({
      code: 'ENTITY_NOT_FOUND',
    });
    expect(create).not.toHaveBeenCalled();
  });
});
