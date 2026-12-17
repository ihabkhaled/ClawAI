import { RabbitMQService } from '@claw/shared-rabbitmq';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MessageRole } from '../../../generated/prisma';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import {
  DEEP_RESEARCH_NOT_FINISHED_CODE,
  DEEP_RESEARCH_RERUN_REFUSED_CODE,
} from '../constants/deep-research.constants';
import {
  DeepResearchSurfaceKind,
  DeepResearchSurfaceRerunResult,
} from '../enums/deep-research-surface-kind.enum';
import { DeepResearchSurfaceRunManager } from '../managers/deep-research-surface-run.manager';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { AccessControlService } from '../services/access-control.service';
import { ChatMessagesService } from '../services/chat-messages.service';

const marker = { kind: DeepResearchSurfaceKind.COMPARE, cardId: 'card-1' };
const row = (id: string, role: MessageRole, metadata: unknown = null) => ({
  id,
  threadId: 't1',
  role,
  content: 'The question',
  provider: null,
  model: null,
  routingMode: null,
  metadata,
  createdAt: new Date('2026-12-17T10:00:00.000Z'),
});
const userTurn = row('user-1', MessageRole.USER, { deepResearchSurface: marker });
const answer = row('answer-1', MessageRole.ASSISTANT, { sourceMessageId: 'user-1' });

function inertDouble(): object {
  return new Proxy(
    {},
    {
      get: (_target, property) =>
        property === 'then' ? undefined : vi.fn().mockResolvedValue(undefined),
    },
  );
}

describe('regenerate and edit on the answers of a Deep research surface run', () => {
  const run = { registerRunner: vi.fn(), rerun: vi.fn() };
  const publish = vi.fn();
  const messages = { findById: vi.fn() };
  let service: ChatMessagesService;

  beforeEach(async () => {
    vi.clearAllMocks();
    messages.findById.mockImplementation(
      async (id: string) => [userTurn, answer].find((message) => message.id === id) ?? null,
    );
    const reference = await Test.createTestingModule({
      providers: [
        ChatMessagesService,
        { provide: DeepResearchSurfaceRunManager, useValue: run },
        { provide: RabbitMQService, useValue: { publish } },
        { provide: ChatMessagesRepository, useValue: messages },
        {
          provide: ChatThreadsRepository,
          useValue: {
            findById: vi.fn(async () => ({ id: 't1', userId: 'u1', routingMode: 'AUTO' })),
          },
        },
        {
          provide: AccessControlService,
          useValue: { assertCanSendMessage: vi.fn(async () => null) },
        },
      ],
    })
      .useMocker(() => inertDouble())
      .compile();
    service = reference.get(ChatMessagesService);
  });

  it('writes the answers again from the same sources and starts no new job and no ordinary re-run', async () => {
    run.rerun.mockResolvedValue(DeepResearchSurfaceRerunResult.STARTED);

    await service.regenerateMessage('answer-1', 'u1');

    expect(run.rerun).toHaveBeenCalledWith({ userId: 'u1', userMessage: userTurn });
    expect(publish).not.toHaveBeenCalled();
  });

  it.each([DeepResearchSurfaceRerunResult.BUSY, DeepResearchSurfaceRerunResult.SOURCES_GONE])(
    'says the run cannot be repeated now (%s)',
    async (result) => {
      run.rerun.mockResolvedValue(result);

      await expect(service.regenerateMessage('answer-1', 'u1')).rejects.toMatchObject({
        code: DEEP_RESEARCH_NOT_FINISHED_CODE,
      });
      expect(publish).not.toHaveBeenCalled();
    },
  );

  it('leaves the regenerate of any other answer to the ordinary path', async () => {
    run.rerun.mockResolvedValue(DeepResearchSurfaceRerunResult.NOT_A_SURFACE);

    await service.regenerateMessage('answer-1', 'u1').catch(() => {});

    expect(run.rerun).toHaveBeenCalledTimes(1);
  });

  it('refuses to edit the question of a surface run: asking again starts a new job', async () => {
    await expect(
      service.editAndRerunMessage('user-1', 'u1', 'A different question'),
    ).rejects.toMatchObject({
      code: DEEP_RESEARCH_RERUN_REFUSED_CODE,
    });
    expect(publish).not.toHaveBeenCalled();
  });
});
