import { afterEach, describe, expect, it, vi } from 'vitest';
import { SortOrder } from '../../../../common/enums';
import { ChatThreadsRepository } from '../chat-threads.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const stored = {
  id: 't1',
  preferredProvider: 'OLLAMA',
  preferredModel: 'kimi-k2.7-code',
  judgeModel: null,
  criticModel: null,
};

const repository = new ChatThreadsRepository(
  prismaDouble({
    chatThread: { findUnique: async () => stored, findMany: async () => [stored] },
  }),
);

describe('ChatThreadsRepository and retired models', () => {
  afterEach(() => vi.useRealTimers());

  it('reads a stored retired pick as its successor, one thread and a list', async () => {
    vi.useFakeTimers({ now: new Date('2027-01-08T00:00:00Z') });
    await expect(repository.findById('t1')).resolves.toMatchObject({ preferredModel: 'glm-5.4' });
    const list = await repository.findAll({ userId: 'u' }, 1, 10, 'createdAt', SortOrder.DESC);
    expect(list[0]?.preferredModel).toBe('glm-5.4');
  });
});
