import { vi } from 'vitest';
import { ChatMessagesRepository } from '../chat-messages.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

// 2026-12-06: a reply finished, then prisma.chatMessage.create() failed with
// "invalid input syntax for type json" because the metadata carried a lone
// surrogate (a half emoji from a cut snippet). The write chokepoint repairs it.
const LONE_HIGH = String.fromCharCode(0xd83d);
const NUL = String.fromCharCode(0);
const REPAIRED = String.fromCharCode(0xfffd);

function build(): {
  repository: ChatMessagesRepository;
  create: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
} {
  const create = vi.fn().mockResolvedValue({ id: 'm1' });
  const update = vi.fn().mockResolvedValue({ id: 'm1' });
  const prisma = prismaDouble({ chatMessage: { create, update } });
  return { repository: new ChatMessagesRepository(prisma), create, update };
}

describe('ChatMessagesRepository writes are Postgres-safe', () => {
  it('repairs a lone surrogate and a NUL anywhere in the metadata of an answer', async () => {
    const { repository, create } = build();

    await repository.create({
      threadId: 't1',
      role: 'ASSISTANT',
      content: `answer${NUL}`,
      metadata: {
        citations: [{ title: `cut${LONE_HIGH}`, snippet: `a${NUL}b`, rank: 1, ok: true }],
        [`key${LONE_HIGH}`]: null,
      },
    });

    const { data } = create.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(data['content']).toBe('answer');
    expect(data['metadata']).toEqual({
      citations: [{ title: `cut${REPAIRED}`, snippet: 'ab', rank: 1, ok: true }],
      [`key${REPAIRED}`]: null,
    });
    expect(JSON.stringify(data['metadata']).toLowerCase()).not.toContain('\ud83d');
  });

  it('keeps a complete emoji and leaves a message without metadata alone', async () => {
    const { repository, create } = build();

    await repository.create({ threadId: 't1', role: 'ASSISTANT', content: 'ok 🔥' });

    const { data } = create.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(data['content']).toBe('ok 🔥');
    expect('metadata' in data).toBe(false);
  });

  it('repairs metadata written later', async () => {
    const { repository, update } = build();

    await repository.updateMetadata('m1', { note: `x${LONE_HIGH}` });

    expect(update).toHaveBeenCalledWith({
      where: { id: 'm1' },
      data: { metadata: { note: `x${REPAIRED}` } },
    });
  });
});
