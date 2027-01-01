import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SortOrder } from '../../../../common/enums';
import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ChatThreadsRepository } from '../chat-threads.repository';

describe.skipIf(!specDatabaseUrl)('ChatThreadsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: ChatThreadsRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new ChatThreadsRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  it('counts a new chat toward the day and reads it back', async () => {
    const userId = randomUUID();
    const thread = await repository.create({ userId, title: 'one' });

    expect(await repository.countCreatedToday(userId)).toBe(1);
    expect((await repository.findById(thread.id))?.title).toBe('one');
    expect(await repository.findById('missing')).toBeNull();
    expect(await repository.createWithinDailyLimit({ userId }, 1)).toBeNull();
  });

  it('gives a snapshot of the owner thread only, oldest first', async () => {
    const userId = randomUUID();
    const thread = await repository.create({ userId, title: 's' });
    for (const [second, content] of [
      [2, 'later'],
      [1, 'earlier'],
    ] as const) {
      await prisma.orm.public.ChatMessage.create({
        threadId: thread.id,
        role: 'USER',
        content,
        createdAt: new Date(Date.UTC(2030, 0, 1, 0, 0, second)),
      });
    }

    const snapshot = await repository.findOwnedSnapshotThread(userId, thread.id, 10);
    expect(snapshot?.thread).toMatchObject({ id: thread.id, title: 's' });
    expect(snapshot?.messages.map((row) => row.content)).toEqual(['earlier', 'later']);
    expect(await repository.findOwnedSnapshotThread(randomUUID(), thread.id, 10)).toBeNull();
  });

  it('lists the owner threads with message counts in the asked order', async () => {
    const userId = randomUUID();
    const b = await repository.create({ userId, title: 'b' });
    const a = await repository.create({ userId, title: 'a' });
    await prisma.orm.public.ChatMessage.create({ threadId: a.id, role: 'USER', content: 'x' });

    const listed = await repository.findAll({ userId }, 1, 10, 'title', SortOrder.ASC);
    expect(listed.map((row) => [row.id, row._count.messages])).toEqual([
      [a.id, 1],
      [b.id, 0],
    ]);
    const newest = await repository.findAll({ userId }, 1, 1, 'createdAt', SortOrder.DESC);
    expect(newest.map((row) => row.id)).toEqual([a.id]);
    expect((await repository.update(b.id, { title: 'c' })).title).toBe('c');
    await expect(repository.update('missing', { title: 'c' })).rejects.toThrow('ChatThread');
  });

  it('copies a thread opening into a branch with its figures, order and lineage', async () => {
    const userId = randomUUID();
    const source = await repository.create({ userId });
    const when = (second: number): Date => new Date(Date.UTC(2030, 0, 1, 0, 0, second));
    const add = (second: number, content: string): PromiseLike<unknown> =>
      prisma.orm.public.ChatMessage.create({
        threadId: source.id,
        role: 'ASSISTANT',
        content,
        createdAt: when(second),
        metadata: second === 1 ? { fileIds: ['f'] } : undefined,
      });
    await add(1, 'one');
    await add(2, 'two');
    await add(3, 'three');
    // Nothing in the service writes this column, so it is set the way an older row holds it.
    await prisma.execute(
      prisma.raw.sql`
        UPDATE "chat_messages" SET "estimated_cost" = 0.00012345 WHERE "thread_id" = ${source.id}`
        .affectedCount()
        .build(),
    );
    const branch = (includePivot: boolean): ReturnType<ChatThreadsRepository['create']> =>
      repository
        .createBranchWithinDailyLimit(
          { userId, branchedFromThreadId: source.id },
          null,
          source.id,
          when(2),
          includePivot,
        )
        .then((row) => row ?? Promise.reject(new Error('no branch')));
    const copied = async (threadId: string): Promise<unknown[]> =>
      (
        await prisma.orm.public.ChatMessage.where({ threadId })
          .orderBy((message) => message.createdAt.asc())
          .all()
      ).map((row) => [row.content, row.createdAt, Number(row.estimatedCost), row.metadata]);

    const withPivot = await branch(true);
    expect(await copied(withPivot.id)).toEqual([
      ['one', when(1), 0.00012345, { fileIds: ['f'] }],
      ['two', when(2), 0.00012345, null],
    ]);
    const before = await branch(false);
    expect(await copied(before.id)).toHaveLength(1);
    expect((await repository.findDirectBranches(userId, source.id)).map((row) => row.id)).toEqual([
      withPivot.id,
      before.id,
    ]);
    expect(await repository.findDirectBranches(randomUUID(), source.id)).toEqual([]);
    expect((await repository.findLineageEntry(userId, withPivot.id))?.id).toBe(withPivot.id);
    expect(await repository.createBranchWithinDailyLimit({ userId }, 1, source.id, when(2))).toBe(
      null,
    );
  });
});
