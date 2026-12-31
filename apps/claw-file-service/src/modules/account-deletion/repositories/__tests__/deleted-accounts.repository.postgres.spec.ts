import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { accountHash } from '../../../../common/utilities/account-lock.utility';
import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { UserDeletedEvent } from '../../schemas/user-deleted-event.schema';
import { DeletedAccountsRepository } from '../deleted-accounts.repository';

describe.skipIf(!specDatabaseUrl)('DeletedAccountsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: DeletedAccountsRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new DeletedAccountsRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const event = (userId: string, round?: number): UserDeletedEvent => ({
    eventId: randomUUID(),
    userId,
    deletedAt: '2030-01-01T00:00:00.000Z',
    round,
  });
  const read = (userId: string) =>
    prisma.orm.public.DeletedAccount.where({ accountHash: accountHash(userId) }).first();

  it('records a deletion once and reopens a finished one only for a repeat round', async () => {
    const userId = randomUUID();
    const hash = accountHash(userId);
    expect(await repository.record(event(''))).toBe(false);
    expect(await repository.record(event(userId))).toBe(true);
    expect(await repository.record(event(userId))).toBe(false);
    expect(await repository.record(event(userId, 1))).toBe(false);
    expect((await read(userId))?.deletedAt.toISOString()).toBe('2030-01-01T00:00:00.000Z');

    await repository.complete(hash, new Date());
    expect(await read(userId)).toMatchObject({ userId: null });
    expect(await repository.record(event(userId))).toBe(false);
    expect(await repository.record(event(userId, 2))).toBe(true);
    expect(await read(userId)).toMatchObject({ userId, purgedAt: null, attempts: 0 });
  });

  it('hands out due purges oldest first, reschedules and discards them', async () => {
    const userId = randomUUID();
    const hash = accountHash(userId);
    await repository.record(event(userId));
    await repository.reschedule(hash, new Date('1990-01-01T00:00:00Z'), 3);
    const cutoff = new Date('1990-06-01T00:00:00Z');

    expect(await repository.findDue(cutoff, 10)).toMatchObject([{ userId, attempts: 3 }]);
    await repository.discard(hash);
    expect(await repository.findDue(cutoff, 10)).toEqual([]);
    expect(await read(userId)).toBeNull();
  });

  it('keeps a settings change but forgets who made it', async () => {
    const userId = randomUUID();
    const key = `spec.${randomUUID()}`;
    await prisma.orm.public.TunableSetting.create({ key, value: '1', updatedByUserId: userId });
    await prisma.orm.public.TunableSettingHistory.create({
      key,
      action: 'UPDATE',
      version: 1,
      reason: 'r',
      actorUserId: userId,
    });
    await repository.anonymiseSettingsActor('');
    await repository.anonymiseSettingsActor(userId);

    expect(await prisma.orm.public.TunableSetting.where({ key }).first()).toMatchObject({
      value: '1',
      updatedByUserId: null,
    });
    expect(await prisma.orm.public.TunableSettingHistory.where({ key }).first()).toMatchObject({
      reason: 'r',
      actorUserId: null,
    });
  });
});
