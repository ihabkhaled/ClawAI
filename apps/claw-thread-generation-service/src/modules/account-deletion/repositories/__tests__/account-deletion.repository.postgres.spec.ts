import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { AccountDeletionRepository } from '../account-deletion.repository';

describe.skipIf(!specDatabaseUrl)('AccountDeletionRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: AccountDeletionRepository;

  const newJob = (ownerId: string) =>
    prisma.orm.public.ThreadGenerationJob.create({
      ownerId,
      correlationId: 'c',
      idempotencyKey: randomUUID(),
      sourceThreadId: 't',
      sourceSnapshot: {},
      sourceSnapshotHash: 'h',
      request: {},
      spendCapMicroUsd: 1n,
      budgetId: 'b',
      publicIntentVersion: '1',
      publicIntentAt: new Date(),
      status: 'COMPLETED',
    });
  const jobsOf = (ownerId: string) =>
    prisma.orm.public.ThreadGenerationJob.where({ ownerId }).select('id').all();

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new AccountDeletionRepository(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  it('erases only that account jobs, remembers it, and erases again on a repeat', async () => {
    const [userId, other] = [randomUUID(), randomUUID()];
    await newJob(userId);
    await newJob(userId);
    await newJob(other);
    expect(await repository.isDeleted(userId)).toBe(false);

    const eventId = randomUUID();
    const first = await repository.applyDeletion(userId, eventId, new Date());

    expect(first).toEqual({ firstTime: true, complete: true });
    expect(await jobsOf(userId)).toEqual([]);
    expect(await jobsOf(other)).toHaveLength(1);
    expect(await repository.isDeleted(userId)).toBe(true);
    expect(await repository.isDeleted(other)).toBe(false);

    await newJob(userId);
    expect(await repository.applyDeletion(userId, eventId, new Date())).toEqual({
      firstTime: false,
      complete: true,
    });
    expect(await jobsOf(userId)).toEqual([]);
  });
});
