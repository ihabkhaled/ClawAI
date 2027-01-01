import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchSurfaceKind } from '../../enums/deep-research-surface-kind.enum';
import { runWithDeepResearchSources } from '../../utilities/deep-research-surface-scope.utility';
import { ChatMessagesRepository } from '../chat-messages.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const marker = { kind: DeepResearchSurfaceKind.BEST_OF_N, cardId: 'card-1' };
const scope = (over: Record<string, unknown> = {}) => ({
  sources: { jobId: 'job-1', result: {} as never },
  marker,
  adoptUserMessageId: 'user-1',
  rerun: false,
  consumed: false,
  ...over,
});

describe('the user message of a surface run on a job', () => {
  const chatMessage = {
    findUnique: vi.fn(),
    update: vi.fn(async ({ data }: { data: unknown }) => ({ id: 'user-1', ...(data as object) })),
    create: vi.fn(async ({ data }: { data: unknown }) => ({ id: 'new', ...(data as object) })),
  };
  const transaction = vi.fn();
  let repository: ChatMessagesRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    chatMessage.findUnique.mockResolvedValue({ id: 'user-1', threadId: 't1' });
    repository = new ChatMessagesRepository(
      prismaDouble({ chatMessage, $transaction: transaction }),
    );
  });

  const input = { threadId: 't1', role: 'USER' as const, content: 'The question' };

  it('updates the message stored at the send in place and counts nothing again', async () => {
    const stored = await runWithDeepResearchSources(scope(), () =>
      repository.create(input as never),
    );

    expect(chatMessage.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-1' } }),
    );
    expect(chatMessage.create).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(stored).toMatchObject({ id: 'user-1', metadata: { deepResearchSurface: marker } });
  });

  it('stores a re-run as a new turn that is not counted against the day', async () => {
    await runWithDeepResearchSources(scope({ rerun: true, adoptUserMessageId: undefined }), () =>
      repository.create(input as never),
    );

    expect(chatMessage.create).toHaveBeenCalledTimes(1);
    expect(transaction).not.toHaveBeenCalled();
    expect(chatMessage.create.mock.calls[0]?.[0]).toMatchObject({
      data: { metadata: { deepResearchSurface: marker } },
    });
  });

  it('never adopts a message of another thread', async () => {
    chatMessage.findUnique.mockResolvedValue({ id: 'user-1', threadId: 'other-thread' });

    await runWithDeepResearchSources(scope(), () => repository.create(input as never));

    expect(chatMessage.update).not.toHaveBeenCalled();
    expect(chatMessage.create).toHaveBeenCalledTimes(1);
  });

  it('treats only the first user message of the run as the slot', async () => {
    transaction.mockResolvedValue({ id: 'later' });

    await runWithDeepResearchSources(scope(), async () => {
      await repository.create(input as never);
      await repository.create({ ...input, content: 'second' } as never);
    });

    expect(chatMessage.update).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('is the ordinary counted path outside a run', async () => {
    transaction.mockResolvedValue({ id: 'plain' });

    await repository.create(input as never);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(chatMessage.update).not.toHaveBeenCalled();
  });
});
