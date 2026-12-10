import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RuntimeV2LoopManager } from '../../managers/runtime-v2-loop.manager';
import { ChatMessagesRepository } from '../../repositories/chat-messages.repository';
import type { MessageRoutedData } from '../../types/execution.types';
import { ChatMessagesService } from '../chat-messages.service';

/**
 * RabbitMQ acks `message.routed` only after the handler ends. A restart after the answer was stored
 * but before the ack delivers the same event again: it must not call (and charge) the model twice.
 */
const routed: MessageRoutedData = {
  messageId: 'msg-1',
  threadId: 'thread-1',
  selectedProvider: 'GEMINI',
  selectedModel: 'gemini-2.5-flash',
  routingMode: 'AUTO',
  timestamp: '2026-12-10T10:00:00.000Z',
};

/** Any collaborator the test does not care about: every method resolves to undefined. */
function inertDouble(): object {
  return new Proxy(
    {},
    {
      get: (_target, property) =>
        property === 'then' ? undefined : vi.fn().mockResolvedValue(undefined),
    },
  );
}

describe('a redelivered message.routed', () => {
  let answers: Array<{ sourceMessageId: string; createdAt: Date }>;
  const hasAnswerSince = vi.fn(async (_threadId: string, sourceMessageId: string, since: Date) =>
    answers.some(
      (answer) => answer.sourceMessageId === sourceMessageId && answer.createdAt >= since,
    ),
  );
  let service: ChatMessagesService;

  beforeEach(async () => {
    vi.clearAllMocks();
    answers = [];
    const moduleReference = await Test.createTestingModule({
      providers: [
        ChatMessagesService,
        { provide: ChatMessagesRepository, useValue: { hasAnswerSince } },
        {
          provide: RuntimeV2LoopManager,
          useValue: { tryHandleRouted: vi.fn(async () => false) },
        },
      ],
    })
      .useMocker(() => inertDouble())
      .compile();
    service = moduleReference.get(ChatMessagesService);
  });

  const answering = () =>
    vi.spyOn(service, 'handleMessageRouted').mockImplementation(async (payload) => {
      answers.push({
        sourceMessageId: payload.messageId,
        createdAt: new Date(Date.parse(payload.timestamp) + 4_000),
      });
    });

  it('does not answer (or charge) a turn that already has its answer', async () => {
    const handle = answering();

    await service['onMessageRouted'](routed);
    await service['onMessageRouted'](routed);

    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('still answers a regenerate: a newer routed event for the same user message', async () => {
    const handle = answering();

    await service['onMessageRouted'](routed);
    await service['onMessageRouted']({ ...routed, timestamp: '2026-12-10T10:05:00.000Z' });

    expect(handle).toHaveBeenCalledTimes(2);
  });

  it('answers a redelivery whose first run was killed before it stored anything', async () => {
    const handle = vi.spyOn(service, 'handleMessageRouted').mockResolvedValue(undefined);

    await service['onMessageRouted'](routed);

    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('answers when the check itself fails, rather than dropping the turn', async () => {
    const handle = answering();
    hasAnswerSince.mockRejectedValueOnce(new Error('database restarting'));

    await service['onMessageRouted'](routed);

    expect(handle).toHaveBeenCalledTimes(1);
  });
});
