// The JSON filter, the one UPDATE and the send lock on a real PostgreSQL. Opt-in: REPLY_CHOICE_PG_URL=<url of a
// migrated throwaway database> runs it; without it the file is skipped.
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaDatabase, type PrismaDatabase } from '../../../../generated/prisma/client';
import { metadataTextIs } from '../../../../common/utilities/json-path-condition.utility';
import { ChatThreadsRepository } from '../../../chat-threads/repositories/chat-threads.repository';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { ReplyChoiceOutcome } from '../../enums/reply-choice-outcome.enum';
import { ChatMessagesRepository } from '../chat-messages.repository';
import { CrossThreadRetrievalRepository } from '../cross-thread-retrieval.repository';
import { ReplyChoiceRepository } from '../reply-choice.repository';

const URL = process.env['REPLY_CHOICE_PG_URL'];

describe.skipIf(URL === undefined)('reply choice on PostgreSQL', () => {
  let prisma: PrismaDatabase;
  beforeAll(() => {
    prisma = createPrismaDatabase(URL ?? '');
  });
  afterAll(async () => {
    await prisma.close();
  });

  async function seed() {
    const userId = `u-${randomUUID()}`;
    const thread = await prisma.orm.public.ChatThread.create({ userId });
    const question = await prisma.orm.public.ChatMessage.create({
      threadId: thread.id,
      role: 'USER',
      content: 'question',
    });
    const lanes = await Promise.all(
      ['a', 'b', 'c'].map(async (content) =>
        prisma.orm.public.ChatMessage.create({
          threadId: thread.id,
          role: 'ASSISTANT',
          content,
          metadata: {
            parallelExecution: true,
            parallelGroupId: question.id,
            status: 'completed',
            nested: { keep: content },
          },
        }),
      ),
    );
    return { userId, threadId: thread.id, ids: lanes.map(({ id }) => id) };
  }
  const reader = () =>
    createLoadedSettingsReader(async () => [storedRow('chat.replyChoiceEnabled', 'true')]);

  it('leaves only the chosen reply in every history read, and rows without metadata stay', async () => {
    const { userId, threadId, ids } = await seed();
    const settings = await reader();
    const choices = new ReplyChoiceRepository(prisma as never);
    const messages = new ChatMessagesRepository(prisma as never, settings);
    const texts = (rows: Array<{ content: string }>): string[] =>
      rows.map(({ content }) => content).sort();

    for (const index of [0, 1]) {
      await expect(choices.choose({ userId, threadId, messageId: ids[index]! })).resolves.toBe(
        ReplyChoiceOutcome.STORED,
      );
      const expected = [['a', 'b'][index]!, 'question'];
      expect(texts(await messages.findRecentByThreadId(threadId, 50))).toEqual(expected);
      expect(texts(await messages.findAllByThreadIdAscending(threadId, 50))).toEqual(expected);
      expect(await messages.countByThreadId(threadId, true)).toBe(2);
      expect(await messages.countByThreadId(threadId)).toBe(4);
      const snapshot = await new ChatThreadsRepository(
        prisma as never,
        settings,
      ).findOwnedSnapshotThread(userId, threadId, 50);
      expect(texts(snapshot?.messages ?? [])).toEqual(expected);
      const other = new CrossThreadRetrievalRepository(prisma as never, settings);
      expect(texts(await other.findMessagesForThreads(userId, [threadId]))).toEqual(expected);
    }
    expect(texts(await messages.findByThreadId(threadId, undefined, 50))).toHaveLength(4);
    const stored = await prisma.orm.public.ChatMessage.where({ id: ids[2]! }).first();
    expect(stored?.metadata).toMatchObject({ replyChoice: 'NOT_CHOSEN', nested: { keep: 'c' } });
  });

  it('two picks at once end with exactly one chosen reply', async () => {
    const { userId, threadId, ids } = await seed();
    const choices = new ReplyChoiceRepository(prisma as never);
    await Promise.all(
      Array.from({ length: 12 }, async (_, i) =>
        choices.choose({ userId, threadId, messageId: ids[i % 3]! }),
      ),
    );
    const { chosen } = await prisma.orm.public.ChatMessage.where({ threadId })
      .where(metadataTextIs(['replyChoice'], 'CHOSEN'))
      .aggregate((agg) => ({ chosen: agg.count() }));
    expect(chosen).toBe(1);
  });

  it('is closed by the next message', async () => {
    const { userId, threadId, ids } = await seed();
    await new ChatMessagesRepository(prisma as never).create({
      threadId,
      role: 'USER',
      content: 'next',
    });
    await expect(
      new ReplyChoiceRepository(prisma as never).choose({ userId, threadId, messageId: ids[0]! }),
    ).resolves.toBe(ReplyChoiceOutcome.CLOSED);
  });
});
