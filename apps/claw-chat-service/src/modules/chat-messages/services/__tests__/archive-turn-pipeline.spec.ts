import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RabbitMQService } from '@claw/shared-rabbitmq';

import { ArchiveTurnManager } from '../../managers/archive-turn.manager';
import { ChatExecutionManager } from '../../managers/chat-execution.manager';
import { ContextAssemblyManager } from '../../managers/context-assembly.manager';
import { LinkFileTurnManager } from '../../managers/link-file-turn.manager';
import { FileTurnManager } from '../../../file-turn/managers/file-turn.manager';
import { ChatMessagesRepository } from '../../repositories/chat-messages.repository';
import { ChatThreadsRepository } from '../../../chat-threads/repositories/chat-threads.repository';
import { NarrationService } from '../narration.service';
import type { MessageRoutedData } from '../../types/execution.types';
import { AccessControlService } from '../access-control.service';
import { ChatMessagesService } from '../chat-messages.service';

/** The routed turn with the archive step in front of the models (ADR-312). Made-up password. */
const PASSWORD = 'Mango-4821!';

const routed: MessageRoutedData = {
  messageId: 'msg-1',
  threadId: 'thread-1',
  selectedProvider: 'FILE_GENERATION',
  selectedModel: 'auto',
  routingMode: 'AUTO',
  timestamp: '2026-12-22T10:00:00.000Z',
};

const userMessage = {
  id: 'msg-1',
  threadId: 'thread-1',
  role: 'USER',
  content: `extract report.7z, password: ${PASSWORD}`,
  metadata: { fileIds: ['file-1'] },
  createdAt: new Date('2026-12-22T09:59:59.000Z'),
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

describe('a routed turn about an uploaded archive', () => {
  const create = vi.fn(async (data: Record<string, unknown>) => ({ id: 'answer-1', ...data }));
  const handle = vi.fn();
  const execute = vi.fn();
  const assemble = vi.fn();
  const publish = vi.fn(async () => {});
  const createUserMessage = vi.fn(async (_userId: string, data: Record<string, unknown>) => ({
    ...userMessage,
    ...data,
  }));
  let recent: unknown[];
  let service: ChatMessagesService;

  beforeEach(async () => {
    vi.clearAllMocks();
    recent = [userMessage];
    const moduleReference = await Test.createTestingModule({
      providers: [
        ChatMessagesService,
        {
          provide: ChatMessagesRepository,
          useValue: {
            create,
            findRecentByThreadId: vi.fn(async () => recent),
            createUserMessageWithinDailyLimit: createUserMessage,
            findById: vi.fn(async () => userMessage),
            findAllByThreadIdAscending: vi.fn(async () => [userMessage]),
          },
        },
        {
          provide: ChatThreadsRepository,
          useValue: {
            findById: vi.fn(async () => ({ id: 'thread-1', userId: 'user-1' })),
            update: vi.fn(async () => {}),
          },
        },
        FileTurnManager,
        { provide: ArchiveTurnManager, useValue: { handle } },
        { provide: LinkFileTurnManager, useValue: { handle: async () => null } },
        {
          provide: AccessControlService,
          useValue: { assertCanSendMessage: vi.fn(async () => null) },
        },
        {
          provide: NarrationService,
          useValue: {
            append: vi.fn(async () => {}),
            read: vi.fn(async () => []),
            reset: vi.fn(async () => {}),
          },
        },
        { provide: ChatExecutionManager, useValue: { execute } },
        { provide: ContextAssemblyManager, useValue: { assemble } },
        { provide: RabbitMQService, useValue: { publish } },
      ],
    })
      .useMocker(() => inertDouble())
      .compile();
    service = moduleReference.get(ChatMessagesService);
  });

  it('keeps a bare reply to the password question from routing', async () => {
    recent = [
      {
        ...userMessage,
        id: 'answer-0',
        role: 'ASSISTANT',
        content: 'Send me its password.',
        metadata: { archiveResult: { code: 'PASSWORD_REQUIRED' } },
      },
    ];

    await service.createMessage('user-1', { threadId: 'thread-1', content: 'MyS3cret!' }, 't');

    expect(createUserMessage.mock.calls[0]?.[1]).toMatchObject({
      content: 'MyS3cret!',
      metadata: { answersArchivePassword: true },
    });
    expect(publish).toHaveBeenCalled();
    expect(JSON.stringify(publish.mock.calls)).not.toContain('MyS3cret!');
  });

  it('answers from the archive step: no model, no context assembly, no password anywhere', async () => {
    handle.mockResolvedValue({
      reply: {
        response: {
          content: 'Here is report.zip.',
          provider: 'CLAW',
          model: 'archive',
          inputTokens: 0,
          outputTokens: 0,
          latencyMs: 1,
        },
        metadata: { archiveResult: { code: 'DELIVERED', fileIds: ['out-1'] } },
      },
      fileIds: [],
    });

    await service.handleMessageRouted(routed);

    expect(handle).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', threadId: 'thread-1' }),
    );
    expect(execute).not.toHaveBeenCalled();
    expect(assemble).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Here is report.zip.' }),
    );
    expect(JSON.stringify(create.mock.calls)).not.toContain(PASSWORD);
    expect(publish.mock.calls.length).toBeGreaterThan(0);
    expect(JSON.stringify(publish.mock.calls)).not.toContain(PASSWORD);
  });

  it('keeps the password from the model when the turn goes on to be answered', async () => {
    handle.mockResolvedValue({ reply: null, fileIds: ['child-1'] });
    assemble.mockRejectedValue(new Error('stop here'));

    await service.handleMessageRouted(routed).catch(() => {});

    expect(assemble).toHaveBeenCalled();
    const seen = JSON.stringify(assemble.mock.calls);
    expect(seen).not.toContain(PASSWORD);
    expect(seen).toContain('child-1');
  });
});
