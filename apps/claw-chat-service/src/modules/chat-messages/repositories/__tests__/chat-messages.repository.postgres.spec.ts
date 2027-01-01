import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { CreateMessageData } from '../../types/chat-messages.types';
import { runWithDeepResearchSources } from '../../utilities/deep-research-surface-scope.utility';
import { ChatMessagesRepository } from '../chat-messages.repository';

const at = (second: number): Date => new Date(Date.UTC(2030, 0, 1, 0, 0, second));

describe.skipIf(!specDatabaseUrl)('ChatMessagesRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: ChatMessagesRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new ChatMessagesRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const thread = async (userId: string = randomUUID()): Promise<string> =>
    (await prisma.orm.public.ChatThread.create({ userId })).id;
  const message = (
    threadId: string,
    extra: Partial<CreateMessageData> & { createdAt?: Date } = {},
  ): ReturnType<PrismaService['orm']['public']['ChatMessage']['create']> =>
    prisma.orm.public.ChatMessage.create({ threadId, role: 'USER', content: 'c', ...extra });
  const ids = (rows: { id: string }[]): string[] => rows.map((row) => row.id);

  it('counts a user turn toward the day, not other roles, and holds the daily limit', async () => {
    const userId = randomUUID();
    const threadId = await thread(userId);
    await repository.create({ threadId, role: 'ASSISTANT', content: 'a' });
    expect(await repository.countUserMessagesToday(userId)).toBe(0);
    await repository.create({ threadId, role: 'USER', content: 'bad\u0000text' });
    expect(await repository.countUserMessagesToday(userId)).toBe(1);

    const data: CreateMessageData = { threadId, role: 'USER', content: 'x' };
    const results = await Promise.all(
      [1, 2, 3].map(async () => repository.createUserMessageWithinDailyLimit(userId, data, 2)),
    );
    expect(results.filter((row) => row !== null)).toHaveLength(1);
    expect(await repository.createUserMessageWithinDailyLimit(userId, data, null)).not.toBeNull();
    expect(await repository.countUserMessagesToday(userId)).toBe(3);
    expect(await repository.countByThreadId(threadId)).toBe(4);
  });

  it('updates the stored send in place when a research run adopts it', async () => {
    const threadId = await thread();
    const sent = await message(threadId, { content: 'first' });
    const run = (adoptUserMessageId: string | undefined): ReturnType<typeof repository.create> =>
      runWithDeepResearchSources(
        { marker: { jobId: 'j' }, adoptUserMessageId, consumed: false } as never,
        async () =>
          repository.create({ threadId, role: 'USER', content: 'again', metadata: { keep: 1 } }),
      );

    const adopted = await run(sent.id);
    expect(adopted).toMatchObject({ id: sent.id, content: 'again' });
    expect(adopted.metadata).toMatchObject({ keep: 1 });
    expect((await run(undefined)).id).not.toBe(sent.id);
    expect((await run('missing')).id).not.toBe(sent.id);
    expect(await repository.countByThreadId(threadId)).toBe(3);
  });

  it('finds the research message and seeds a question before its report', async () => {
    const threadId = await thread();
    await repository.createResearchSeed(
      { threadId, role: 'USER', content: 'q' },
      { threadId, role: 'ASSISTANT', content: 'r', metadata: { deepResearch: { jobId: 'job' } } },
      at(1),
    );

    const page = await repository.findByThreadId(threadId, undefined, 10);
    expect(page.map((row) => row.content)).toEqual(['r', 'q']);
    expect(page[1]?.createdAt.getTime()).toBe(at(1).getTime());
    expect((await repository.findResearchMessage(threadId, 'job'))?.content).toBe('r');
    expect(await repository.findResearchMessage(threadId, 'other')).toBeNull();
    expect((await repository.findById(page[0]?.id ?? ''))?.content).toBe('r');
    expect(await repository.findById('missing')).toBeNull();
  });

  it('pages by message id without skipping rows that share a millisecond', async () => {
    const threadId = await thread();
    const rows = [];
    for (const second of [1, 2, 2, 3]) {
      rows.push(await message(threadId, { createdAt: at(second) }));
    }
    const all = ids(await repository.findByThreadId(threadId, undefined, 10));
    const paged: string[] = [];
    let before: string | undefined;
    for (let turn = 0; turn < 5; turn += 1) {
      const [next] = await repository.findByThreadId(threadId, before, 1);
      if (next === undefined) break;
      paged.push(next.id);
      before = next.id;
    }

    expect(paged).toEqual(all);
    expect(all[0]).toBe(rows[3]?.id);
    expect(all[3]).toBe(rows[0]?.id);
    expect(await repository.findByThreadId(threadId, 'missing', 10)).toEqual([]);
  });

  it('searches as plain text and reads the thread in either direction', async () => {
    const threadId = await thread();
    const literal = await message(threadId, { content: 'Save 100% NOW', createdAt: at(1) });
    const other = await message(threadId, { content: 'save 100 now', createdAt: at(2) });
    const tool = await message(threadId, {
      role: 'TOOL',
      content: 'ran',
      metadata: { n: 1 },
      createdAt: at(3),
    });

    const found = await repository.searchByThreadId(threadId, '100% now', 5);
    expect(found).toEqual([
      { id: literal.id, role: 'USER', content: 'Save 100% NOW', createdAt: at(1) },
    ]);
    expect(ids(await repository.findAllByThreadIdAscending(threadId, 2))).toEqual([
      literal.id,
      other.id,
    ]);
    expect(ids(await repository.findRecentByThreadId(threadId, 2))).toEqual([tool.id, other.id]);
    expect(await repository.findToolRowsByThreadId(threadId)).toEqual([
      { content: 'ran', metadata: { n: 1 } },
    ]);
    expect((await repository.findLatestByThreadIdAndRole(threadId, 'USER'))?.id).toBe(other.id);
    expect(await repository.findLatestByThreadIdAndRole(threadId, 'SYSTEM')).toBeNull();
  });

  it('knows whether a turn was answered and measures long answers only', async () => {
    const threadId = await thread();
    const model = randomUUID();
    const answer = { role: 'ASSISTANT' as const, provider: 'p', model };
    await message(threadId, {
      ...answer,
      outputTokens: 500,
      latencyMs: 900,
      metadata: { sourceMessageId: 's1' },
      createdAt: at(5),
    });
    await message(threadId, { ...answer, outputTokens: 5, latencyMs: 900 });
    await message(threadId, { ...answer, outputTokens: 800, latencyMs: 0 });

    expect(await repository.hasAnswerSince(threadId, 's1', at(5))).toBe(true);
    expect(await repository.hasAnswerSince(threadId, 's1', at(6))).toBe(false);
    expect(await repository.hasAnswerSince(threadId, 's2', at(1))).toBe(false);
    expect(await repository.recentSpeedSamples('p', model, 100, 10)).toEqual([
      { outputTokens: 500, latencyMs: 900 },
    ]);
  });

  it('rewinds and deletes only inside the thread', async () => {
    const threadId = await thread();
    const elsewhere = await message(await thread());
    const first = await message(threadId, { createdAt: at(1) });
    await message(threadId, { createdAt: at(2) });
    await message(threadId, { createdAt: at(3) });

    expect(await repository.deleteAfterMessage(threadId, elsewhere.id)).toBeNull();
    expect(await repository.deleteCreatedAfter(threadId, at(2))).toBe(1);
    expect(await repository.deleteAfterMessage(threadId, first.id)).toBe(1);
    expect(await repository.countByThreadId(threadId)).toBe(1);
    expect(await repository.deleteByThreadId(threadId)).toBe(1);
    expect(await repository.findById(elsewhere.id)).not.toBeNull();
  });

  it('keeps the first text on edit and stores feedback', async () => {
    const { id } = await message(await thread(), { content: 'v1' });
    await repository.replaceContent(id, 'v2', 'v1');
    await repository.replaceContent(id, 'v3', null);

    expect(await repository.findById(id)).toMatchObject({ content: 'v3', originalContent: 'v1' });
    expect((await repository.findById(id))?.editedAt).toBeInstanceOf(Date);
    expect((await repository.updateFeedback(id, 'up')).feedback).toBe('up');
    expect((await repository.updateFeedback(id, null)).feedback).toBeNull();
    await expect(repository.updateFeedback('missing', 'up')).rejects.toThrow('ChatMessage');
    await expect(repository.replaceContent('missing', 'x', null)).rejects.toThrow('ChatMessage');
  });

  it('gives the day count back only for an unpublished runtime start', async () => {
    const userId = randomUUID();
    const threadId = await thread(userId);
    const send = async (publicationState: string): Promise<string> =>
      (
        await repository.create({
          threadId,
          role: 'USER',
          content: 'go',
          metadata: {
            runtimeV2: {
              runId: 'run-12345',
              generation: 'gen-12345',
              clientRequestId: 'req-12345',
              publicationState,
            },
          },
        })
      ).id;
    const pending = await send('pending');
    const confirmed = await send('confirmed');

    await repository.deleteById(confirmed);
    expect(await repository.countUserMessagesToday(userId)).toBe(2);
    await repository.deleteById(pending);
    expect(await repository.countUserMessagesToday(userId)).toBe(1);
    expect(await repository.findById(pending)).toBeNull();
    await expect(repository.deleteById(pending)).rejects.toThrow('ChatMessage');
  });

  it('quotes only user and assistant messages of the same thread', async () => {
    const threadId = await thread();
    const mine = await message(threadId);
    const tool = await message(threadId, { role: 'TOOL' });
    const elsewhere = await message(await thread());

    expect(
      await repository.findQuotableInThread(threadId, [mine.id, tool.id, elsewhere.id]),
    ).toEqual([{ id: mine.id, role: 'USER' }]);
  });

  it('moves a context save once, taking over an abandoned one only with its claim time', async () => {
    const { id } = await message(await thread(), {
      metadata: { contextSave: { status: 'PENDING' } },
    });
    const saving = (savingSince: string): Record<string, unknown> => ({
      contextSave: { status: 'SAVING', savingSince },
    });
    const move = (from: string, to: string, since?: string): Promise<boolean> =>
      repository.transitionContextSave(id, from, saving(to) as never, since);

    expect(await move('PENDING', 't1')).toBe(true);
    expect(await move('PENDING', 't2')).toBe(false);
    expect(await move('SAVING', 't2', 'wrong')).toBe(false);
    expect(await move('SAVING', 't2', 't1')).toBe(true);
    expect((await repository.findById(id))?.metadata).toEqual(saving('t2'));
  });

  it('writes metadata, closes a waiting delete card once and counts re-runs', async () => {
    const { id } = await message(await thread());
    await repository.updateMetadata(id, { fileDelete: { status: 'NEEDS_CONFIRM' } });
    expect(await repository.closeFileDelete(id, { fileDelete: { status: 'DONE' } })).toBe(true);
    expect(await repository.closeFileDelete(id, { fileDelete: { status: 'CANCEL' } })).toBe(false);
    await repository.countFileRerun(id);
    await repository.countFileRerun(id);
    expect((await repository.findById(id))?.metadata).toEqual({
      fileDelete: { status: 'DONE' },
      fileRunCounter: 2,
    });
    const bare = await message(await thread());
    await repository.countFileRerun(bare.id);
    expect((await repository.findById(bare.id))?.metadata).toEqual({ fileRunCounter: 1 });
    await expect(repository.updateMetadata('missing', {})).rejects.toThrow('ChatMessage');
  });

  it('rewrites an assistant report and says when it is gone', async () => {
    const threadId = await thread();
    const report = await message(threadId, { role: 'ASSISTANT' });
    const user = await message(threadId);
    const patch = { content: 'section', metadata: { step: 2 } };

    expect(
      await repository.updateAssistantContent(report.id, { ...patch, provider: 'p', model: 'm' }),
    ).toBe(true);
    expect(await repository.updateAssistantContent(report.id, patch)).toBe(true);
    expect(await repository.findById(report.id)).toMatchObject({
      content: 'section',
      provider: 'p',
      model: 'm',
      metadata: { step: 2 },
    });
    expect(await repository.updateAssistantContent(user.id, patch)).toBe(false);
  });
});
