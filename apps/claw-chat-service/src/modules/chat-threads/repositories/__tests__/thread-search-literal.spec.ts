import { describe, expect, it, vi } from 'vitest';

import { ThreadOrigin } from '../../../../generated/prisma';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { ChatThreadsRepository } from '../chat-threads.repository';

// The search becomes an ILIKE pattern, so an unescaped % or _ matched every thread.
describe('thread search reads % and _ as the characters typed', () => {
  it.each([
    ['%', String.raw`\%`],
    ['_', String.raw`\_`],
    [String.raw`50% a_b\c`, String.raw`50\% a\_b\\c`],
    ['zebra', 'zebra'],
  ])('%s', async (typed, sent) => {
    const count = vi.fn().mockResolvedValue(0);
    const repository = new ChatThreadsRepository(prismaDouble({ chatThread: { count } }));

    await repository.countAll({ userId: 'u', origin: ThreadOrigin.WEB, search: typed });

    expect(count.mock.calls[0]?.[0].where.OR).toEqual([
      { title: { contains: sent, mode: 'insensitive' } },
      { messages: { some: { content: { contains: sent, mode: 'insensitive' } } } },
    ]);
  });
});
