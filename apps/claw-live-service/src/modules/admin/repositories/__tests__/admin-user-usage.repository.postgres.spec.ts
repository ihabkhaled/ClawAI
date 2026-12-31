import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  seedSession,
  seedStream,
} from '../../../../infrastructure/database/prisma/__tests__/support/live-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { AdminUserUsageRepository } from '../admin-user-usage.repository';

describe.skipIf(!specDatabaseUrl)('AdminUserUsageRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: AdminUserUsageRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new AdminUserUsageRepository(prisma);
  });

  afterAll(async () => close());

  it('reads one user’s months, charges since a date and open sessions', async () => {
    const userId = `user-${randomUUID()}`;
    await prisma.orm.public.LiveUsageMonth.createAndCount([
      { userId, month: '2026-01', freeSecondsUsed: 10, paidSeconds: 20 },
      { userId, month: '2026-02', freeSecondsUsed: 30 },
      { userId: 'other-user', month: `${randomUUID()}` },
    ]);
    const charge = (microUsd: bigint, createdAt: string): Promise<unknown> =>
      prisma.orm.public.LiveUsageCharge.create({
        idempotencyKey: randomUUID(),
        userId,
        kind: 'PAID',
        policyVersion: 1,
        microUsd,
        createdAt: new Date(createdAt),
      });
    await charge(9_000_000_000n, '2026-02-01');
    await charge(1n, '2026-02-02');
    await charge(500n, '2025-01-01');
    const streamId = await seedStream(prisma);
    await seedSession(prisma, streamId, { userId, state: 'ACTIVE' });
    await seedSession(prisma, streamId, { userId, state: 'DETACHED' });

    expect(await repository.months(userId)).toEqual([
      { month: '2026-02', freeSecondsUsed: 30, paidSeconds: 0 },
      { month: '2026-01', freeSecondsUsed: 10, paidSeconds: 20 },
    ]);
    expect(await repository.chargedSince(userId, new Date('2026-01-01'))).toBe(9_000_000_001n);
    expect(await repository.chargedSince('nobody', new Date('2026-01-01'))).toBe(0n);
    expect(await repository.countOpenSessions(userId)).toBe(1);
  });
});
