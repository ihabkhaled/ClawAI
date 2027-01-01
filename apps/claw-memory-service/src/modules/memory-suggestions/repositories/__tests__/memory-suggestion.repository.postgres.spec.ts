import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MemorySuggestionStatus, MemoryType } from '../../../../generated/prisma';
import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { MemorySuggestionRepository } from '../memory-suggestion.repository';

describe.skipIf(!specDatabaseUrl)('MemorySuggestionRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: MemorySuggestionRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new MemorySuggestionRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const make = (userId: string): ReturnType<MemorySuggestionRepository['create']> =>
    repository.create({
      userId,
      type: MemoryType.FACT,
      content: randomUUID(),
      confidence: 0.5,
      sensitivity: 'NORMAL',
    });

  it('stores a pending suggestion, lists it newest first and only for its owner', async () => {
    const userId = randomUUID();
    const first = await make(userId);
    const second = await make(userId);
    await make(randomUUID());

    expect(first).toMatchObject({ status: 'PENDING', reason: null, textOrigin: null });
    expect((await repository.findAll({ userId }, 1, 10)).map((row) => row.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect((await repository.findAll({ userId }, 2, 1)).map((row) => row.id)).toEqual([first.id]);
    expect(await repository.countAll({ userId })).toBe(2);
    expect(await repository.findByIds([])).toEqual([]);
    expect(await repository.findByIds([first.id, 'missing'])).toEqual([first]);
    expect(await repository.findById('missing')).toBeNull();
  });

  it('records a decision and filters by status', async () => {
    const userId = randomUUID();
    const { id } = await make(userId);
    const decided = await repository.decide(id, {
      status: MemorySuggestionStatus.APPROVED,
      decidedBy: userId,
      resultingMemoryId: 'm1',
    });

    expect(decided).toMatchObject({ status: 'APPROVED', resultingMemoryId: 'm1' });
    expect(decided.decidedAt).toBeInstanceOf(Date);
    expect((await repository.findById(id))?.decidedBy).toBe(userId);
    expect(await repository.countAll({ userId, status: MemorySuggestionStatus.PENDING })).toBe(0);
    await expect(
      repository.decide('missing', { status: 'REJECTED', decidedBy: userId }),
    ).rejects.toThrow('MemorySuggestion');
  });

  it('expires only the pending ones older than the cut-off', async () => {
    const userId = randomUUID();
    const pending = await make(userId);
    const dismissed = await make(userId);
    await repository.decide(dismissed.id, { status: 'DISMISSED', decidedBy: userId });

    expect(await repository.expireOlderThan(new Date(pending.createdAt.getTime() - 1000))).toBe(0);
    expect((await repository.findById(pending.id))?.status).toBe('PENDING');
    // Every other spec file makes its own rows now, so the cut-off reaches back to this one only.
    await prisma.orm.public.MemorySuggestion.where({ id: pending.id }).updateFirst({
      createdAt: new Date('2000-01-01T00:00:00Z'),
    });
    expect(await repository.expireOlderThan(new Date('2000-01-02T00:00:00Z'))).toBe(1);
    expect(await repository.findById(pending.id)).toMatchObject({
      status: 'EXPIRED',
      decidedBy: 'system',
    });
    expect((await repository.findById(dismissed.id))?.status).toBe('DISMISSED');
  });
});
