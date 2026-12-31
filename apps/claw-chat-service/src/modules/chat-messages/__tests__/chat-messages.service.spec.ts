import { AppConfig } from '../../../app/config/app.config';
import { type Mock, vi } from 'vitest';
import { ChatMessagesService } from '../services/chat-messages.service';
import { type ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { type ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { type ChatExecutionManager } from '../managers/chat-execution.manager';
import { type ContextAssemblyManager } from '../managers/context-assembly.manager';
import { type AnswerRepairManager } from '../managers/answer-repair.manager';
import { type TaskDecompositionManager } from '../managers/task-decomposition.manager';
import { type ConsensusExecutionManager } from '../managers/consensus-execution.manager';
import { type EscalationChainManager } from '../managers/escalation-chain.manager';
import { type ParallelExecutionManager } from '../managers/parallel-execution.manager';
import { type BestOfNManager } from '../managers/best-of-n.manager';
import { type CostEnsembleManager } from '../managers/cost-ensemble.manager';
import { type VerifierManager } from '../managers/verifier.manager';
import { type PipelineManager } from '../managers/pipeline.manager';
import { type RolePackManager } from '../managers/role-pack.manager';
import { type ChatStreamService } from '../services/chat-stream.service';
import { type RouterTraceStreamService } from '../services/router-trace-stream.service';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { RepairType } from '../../../common/enums/repair-type.enum';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { currentLocalOnlyTurn } from '../utilities/local-only-turn.utility';
import { ATTACHMENT_ONLY_ROUTING_HINT } from '../constants/attachment-only-turn.constants';

const mockThread = {
  id: 'thread-1',
  userId: 'user-1',
  title: 'Test Thread',
  routingMode: 'AUTO' as const,
  lastProvider: null,
  lastModel: null,
  preferredProvider: null,
  preferredModel: null,
  isPinned: false,
  isArchived: false,
  systemPrompt: null,
  temperature: 0.7,
  maxTokens: null,
  judgeEnabled: false,
  judgeModel: null,
  criticEnabled: false,
  criticModel: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockMessage = {
  id: 'msg-1',
  threadId: 'thread-1',
  role: 'USER' as const,
  content: 'Hello world',
  provider: null,
  model: null,
  routingMode: null,
  routerModel: null,
  usedFallback: false,
  inputTokens: null,
  outputTokens: null,
  estimatedCost: null,
  latencyMs: null,
  feedback: null,
  metadata: null,
  createdAt: new Date(),
};

const mockMessagesRepository = (): Record<keyof ChatMessagesRepository, Mock> => ({
  create: vi.fn(),
  countFileRerun: vi.fn(),
  closeFileDelete: vi.fn(),
  updateAssistantContent: vi.fn().mockResolvedValue(true),
  findLatestByThreadIdAndRole: vi.fn(),
  createUserMessageWithinDailyLimit: vi.fn(),
  countUserMessagesToday: vi.fn().mockResolvedValue(0),
  findQuotableInThread: vi.fn().mockResolvedValue([]),
  transitionContextSave: vi.fn().mockResolvedValue(true),
  findById: vi.fn(),
  findByThreadId: vi.fn(),
  searchByThreadId: vi.fn().mockResolvedValue([]),
  findRecentByThreadId: vi.fn(),
  recentSpeedSamples: vi.fn().mockResolvedValue([]),
  hasAnswerSince: vi.fn().mockResolvedValue(false),
  findAllByThreadIdAscending: vi.fn(),
  countByThreadId: vi.fn(),
  updateFeedback: vi.fn(),
  updateMetadata: vi.fn(),
  deleteById: vi.fn(),
  deleteByThreadId: vi.fn(),
  deleteCreatedAfter: vi.fn().mockResolvedValue(0),
  deleteAfterMessage: vi.fn().mockResolvedValue(0),
  findToolRowsByThreadId: vi.fn().mockResolvedValue([]),
  replaceContent: vi.fn().mockResolvedValue(undefined),
  findResearchMessage: vi.fn(),
  createResearchSeed: vi.fn(),
});

const mockThreadsRepository = (): Partial<Record<keyof ChatThreadsRepository, Mock>> => ({
  countCreatedToday: vi.fn().mockResolvedValue(0),
  findById: vi.fn(),
  update: vi.fn().mockResolvedValue(undefined),
});

const mockExecutionManager = (): Partial<Record<keyof ChatExecutionManager, Mock>> => ({
  execute: vi.fn(),
});

const mockContextAssembly = (): Partial<Record<keyof ContextAssemblyManager, Mock>> => ({
  // The injected count is asked for on every stored answer, because the number
  // the transcript reports has to be the number the prompt carried.
  injectedMemories: vi.fn().mockReturnValue([]),
  assemble: vi.fn().mockResolvedValue({
    systemPrompt: null,
    threadMessages: [],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    tokenBudget: 4096,
  }),
  buildPromptString: vi.fn().mockReturnValue(''),
  buildChatMessages: vi.fn().mockReturnValue([]),
});

const mockRabbitMQ = (): Partial<Record<keyof RabbitMQService, Mock>> => ({
  publish: vi.fn().mockResolvedValue(void 0),
  subscribe: vi.fn().mockResolvedValue(void 0),
});

describe('ChatMessagesService', () => {
  let service: ChatMessagesService;
  let messagesRepo: ReturnType<typeof mockMessagesRepository>;
  let threadsRepo: ReturnType<typeof mockThreadsRepository>;
  let executionManager: ReturnType<typeof mockExecutionManager>;
  let contextAssembly: ReturnType<typeof mockContextAssembly>;
  let rabbitMQ: ReturnType<typeof mockRabbitMQ>;
  let streamService: Partial<Record<keyof ChatStreamService, Mock>>;
  let assertCanSendMessage: Mock;
  let assertCanUseLabModel: Mock;

  beforeEach(() => {
    messagesRepo = mockMessagesRepository();
    messagesRepo.createUserMessageWithinDailyLimit.mockResolvedValue(mockMessage);
    threadsRepo = mockThreadsRepository();
    executionManager = mockExecutionManager();
    contextAssembly = mockContextAssembly();
    rabbitMQ = mockRabbitMQ();
    streamService = {
      emitRequestAccepted: vi.fn(),
      emitCompletion: vi.fn(),
      emitError: vi.fn(),
    };
    assertCanSendMessage = vi.fn().mockResolvedValue({
      isAdmin: false,
      plan: { limits: { messagesPerDay: 12 } },
      allowedModels: [],
    });
    assertCanUseLabModel = vi.fn().mockResolvedValue(undefined);
    service = new ChatMessagesService(
      messagesRepo as unknown as ChatMessagesRepository,
      threadsRepo as unknown as ChatThreadsRepository,
      executionManager as unknown as ChatExecutionManager,
      contextAssembly as unknown as ContextAssemblyManager,
      { executeParallel: vi.fn() } as unknown as ParallelExecutionManager,
      { executeConsensus: vi.fn() } as unknown as ConsensusExecutionManager,
      { executeEscalationChain: vi.fn() } as unknown as EscalationChainManager,
      { executeRepair: vi.fn() } as unknown as AnswerRepairManager,
      { executeDecomposition: vi.fn() } as unknown as TaskDecompositionManager,
      { executeBestOfN: vi.fn() } as unknown as BestOfNManager,
      { executeCostEnsemble: vi.fn() } as unknown as CostEnsembleManager,
      { executeVerify: vi.fn() } as unknown as VerifierManager,
      { executePipeline: vi.fn() } as unknown as PipelineManager,
      { executeRolePack: vi.fn() } as unknown as RolePackManager,
      streamService as unknown as ChatStreamService,
      { render: vi.fn().mockReturnValue(0) } as unknown as RouterTraceStreamService,
      rabbitMQ as unknown as RabbitMQService,
      {
        write: vi.fn().mockResolvedValue(undefined),
        getByMessageId: vi.fn(),
      } as unknown as ConstructorParameters<typeof ChatMessagesService>[17],
      {
        assertCanSendMessage,
        assertCanUseLabModel,
        assertCanUsePickedLocalModel: vi.fn().mockResolvedValue(undefined),
        listLocalModels: vi.fn().mockResolvedValue({
          privacyFirstAvailable: true,
          models: [{ provider: 'local-ollama', model: 'gemma3:4b' }],
        }),
        assertResearchAccess: vi.fn(),
        hasResearchAccess: vi.fn().mockResolvedValue(true),
        hasPlanFeatureFor: vi.fn().mockResolvedValue(true),
        allowedAutomaticModels: vi.fn(async (_userId: string, models: unknown[]) => models),
        recordUsage: vi.fn(),
      } as unknown as ConstructorParameters<typeof ChatMessagesService>[18],
      // ResearchEnricherManager was removed from this service on 2026-09-10:
      // its only consumer here was runEnricherTranscript, which had no
      // production callers. The manager itself lives on for the orchestration
      // managers that do use it.
      { tryHandleRouted: vi.fn().mockResolvedValue(false) } as unknown as ConstructorParameters<
        typeof ChatMessagesService
      >[19],
      { run: vi.fn().mockResolvedValue(null) } as unknown as ConstructorParameters<
        typeof ChatMessagesService
      >[20],
      {
        reset: vi.fn().mockResolvedValue(undefined),
        append: vi.fn().mockResolvedValue(undefined),
        read: vi.fn().mockResolvedValue([]),
      } as unknown as ConstructorParameters<typeof ChatMessagesService>[21],
    );
  });

  // Multimodal batch 8: message.created carries the attachments' real mime
  // types and the modalities they need, so AUTO ranks by modality fit; the
  // AUTO research planner sees a short digest of their derived text.
  describe('the files of the thread on message.created', () => {
    const manifest = vi.fn();
    const items = [{ handle: 'FILE1', name: 'photo.jpg' }];

    beforeEach(() => {
      manifest.mockReset().mockResolvedValue({ items });
      Object.assign(service, { fileRefs: { manifest } });
      threadsRepo.findById?.mockResolvedValue(mockThread);
      messagesRepo.findRecentByThreadId.mockResolvedValue([
        { ...mockMessage, id: 'msg-0', content: 'here', createdAt: new Date(0) },
      ]);
    });

    it('sends the list a new turn can act on, read from the turn and what came before it', async () => {
      await service.createMessage('user-1', { threadId: 'thread-1', content: 'png' }, '');

      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({ fileManifest: { items } }),
      );
      const [user, rows] = manifest.mock.calls[0] as [string, { id: string }[]];
      expect(user).toBe('user-1');
      expect(rows.map((row) => row.id)).toEqual(['msg-0', 'msg-1']);
    });

    it('still sends the message when the list cannot be read', async () => {
      manifest.mockRejectedValue(new Error('file-service down'));

      await service.createMessage('user-1', { threadId: 'thread-1', content: 'png' }, '');

      const [, payload] = (rabbitMQ.publish?.mock.calls[0] ?? []) as [string, object];
      expect(payload).toMatchObject({ messageId: 'msg-1' });
      expect(payload).not.toHaveProperty('fileManifest');
    });

    it('counts an edited turn as a new run, so its file is not taken for a repeat', async () => {
      messagesRepo.findById.mockResolvedValue({ ...mockMessage, originalContent: null });

      await service.editAndRerunMessage('msg-1', 'user-1', 'as webp');

      expect(messagesRepo.countFileRerun).toHaveBeenCalledWith('msg-1');
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({ fileManifest: { items }, regenerate: true }),
      );
    });
  });

  describe('attachment modality on message.created', () => {
    const attachmentInfo = {
      mimeTypes: vi.fn(async () => Promise.resolve(['video/mp4', 'image/png'])),
      textOnly: vi.fn(async () =>
        Promise.resolve([
          {
            id: 'vid-1',
            filename: 'clip.mp4',
            mimeType: 'video/mp4',
            content: null,
            extractedText: '[00:00–00:05] Meet Ada Lovelace.',
          },
        ]),
      ),
    };

    beforeEach(() => {
      attachmentInfo.mimeTypes.mockClear();
      attachmentInfo.textOnly.mockClear();
      Object.assign(service, { attachmentInfo });
      threadsRepo.findById?.mockResolvedValue(mockThread);
    });

    it('publishes the mime types, the required modalities and what chat can transform', async () => {
      await service.createMessage(
        'user-1',
        { threadId: 'thread-1', content: 'What happens at 0:20?', fileIds: ['vid-1', 'img-1'] },
        '',
      );

      expect(attachmentInfo.mimeTypes).toHaveBeenCalledWith(['vid-1', 'img-1'], 'user-1');
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({
          attachmentMimeTypes: ['video/mp4', 'image/png'],
          requiredModalities: ['IMAGE_INPUT', 'VIDEO_INPUT'],
          // The mocked plan has no helper vision: the image is not transformable.
          transformableModalities: ['VIDEO_INPUT'],
        }),
      );
    });

    it('publishes exactly the old event when there are no attachments', async () => {
      await service.createMessage('user-1', { threadId: 'thread-1', content: 'Hello' }, '');

      expect(attachmentInfo.mimeTypes).not.toHaveBeenCalled();
      const [, payload] = (rabbitMQ.publish?.mock.calls[0] ?? []) as [
        string,
        Record<string, unknown>,
      ];
      expect(payload).not.toHaveProperty('attachmentMimeTypes');
      expect(payload).not.toHaveProperty('requiredModalities');
    });

    it('AUTO crawls the platform own site when the user asks about the platform', async () => {
      vi.spyOn(AppConfig, 'get').mockReturnValue({
        PUBLIC_SITE_URL: 'https://claw.test/',
      } as unknown as ReturnType<typeof AppConfig.get>);
      const orchestrator = {
        run: vi.fn().mockResolvedValue(null),
        confirmsPlatformQuestion: vi.fn().mockResolvedValue(true),
      };
      Object.assign(service, { researchOrchestrator: orchestrator });

      await service.createMessage(
        'user-1',
        { threadId: 'thread-1', content: 'what is this webapp', researchMode: ResearchMode.AUTO },
        'token',
      );

      await vi.waitFor(() => {
        expect(orchestrator.run).toHaveBeenCalledWith(
          expect.objectContaining({ selfSiteUrl: 'https://claw.test' }),
        );
      });
    });

    it('hands the AUTO research planner a short digest of the attachments', async () => {
      vi.spyOn(AppConfig, 'get').mockReturnValue({
        PUBLIC_SITE_URL: 'https://claw.test',
      } as unknown as ReturnType<typeof AppConfig.get>);
      const orchestrator = { run: vi.fn().mockResolvedValue(null) };
      Object.assign(service, { researchOrchestrator: orchestrator });

      await service.createMessage(
        'user-1',
        {
          threadId: 'thread-1',
          content: 'Listen to this clip and research the person mentioned',
          fileIds: ['vid-1'],
          researchMode: ResearchMode.AUTO,
        },
        'token',
      );

      await vi.waitFor(() => {
        expect(orchestrator.run).toHaveBeenCalledWith(
          expect.objectContaining({
            attachmentDigest: expect.stringContaining('Meet Ada Lovelace') as string,
          }),
        );
      });
      expect(attachmentInfo.textOnly).toHaveBeenCalledWith(['vid-1'], 'user-1');
    });
  });

  describe('createMessage', () => {
    it('should create a message and publish event', async () => {
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.create.mockResolvedValue(mockMessage);

      const result = await service.createMessage(
        'user-1',
        { threadId: 'thread-1', content: 'Hello world' },
        '',
      );

      expect(result).toEqual(mockMessage);
      expect(messagesRepo.createUserMessageWithinDailyLimit).toHaveBeenCalledWith(
        'user-1',
        {
          threadId: 'thread-1',
          role: 'USER',
          content: 'Hello world',
          routingMode: 'AUTO',
        },
        12,
      );
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({
          messageId: 'msg-1',
          threadId: 'thread-1',
          userId: 'user-1',
        }),
      );
    });

    // routing-service drops a message.created with empty content, so an
    // attachment-only send used to be stored and never answered.
    it('stores an attachment-only send empty but routes it on a hint', async () => {
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.createUserMessageWithinDailyLimit.mockResolvedValue({
        ...mockMessage,
        content: '',
        metadata: { fileIds: ['file-1'] },
      });

      await service.createMessage(
        'user-1',
        { threadId: 'thread-1', content: '', fileIds: ['file-1'] },
        '',
      );

      expect(messagesRepo.createUserMessageWithinDailyLimit).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({ content: '' }),
        12,
      );
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({ content: ATTACHMENT_ONLY_ROUTING_HINT }),
      );
    });

    describe('quotes', () => {
      const quotes = [{ sourceMessageId: 'msg-src', text: 'the Paris plan' }];

      it('stores each quote with the role of the message it came from', async () => {
        threadsRepo.findById!.mockResolvedValue(mockThread);
        messagesRepo.findQuotableInThread.mockResolvedValue([{ id: 'msg-src', role: 'ASSISTANT' }]);

        await service.createMessage(
          'user-1',
          { threadId: 'thread-1', content: 'Why?', quotes },
          '',
        );

        expect(messagesRepo.findQuotableInThread).toHaveBeenCalledWith('thread-1', ['msg-src']);
        expect(messagesRepo.createUserMessageWithinDailyLimit).toHaveBeenCalledWith(
          'user-1',
          expect.objectContaining({
            content: 'Why?',
            metadata: {
              quotes: [
                { sourceMessageId: 'msg-src', sourceRole: 'ASSISTANT', text: 'the Paris plan' },
              ],
            },
          }),
          12,
        );
      });

      it('refuses a quote whose source is not in this thread, before storing anything', async () => {
        // The repository reads under threadId, so a message from another
        // conversation comes back absent — the same answer as a deleted one.
        threadsRepo.findById!.mockResolvedValue(mockThread);
        messagesRepo.findQuotableInThread.mockResolvedValue([]);

        await expect(
          service.createMessage('user-1', { threadId: 'thread-1', content: 'Why?', quotes }, ''),
        ).rejects.toMatchObject({ code: 'QUOTE_SOURCE_NOT_FOUND', status: 404 });
        expect(messagesRepo.createUserMessageWithinDailyLimit).not.toHaveBeenCalled();
      });

      // Rich answers stage 6: the answers are checked against the set stored in THIS thread and the
      // server writes the words, before anything is counted or stored.
      describe('answers to a question set', () => {
        const source = {
          ...mockMessage,
          id: 'msg-q',
          role: 'ASSISTANT',
          metadata: {
            blocks: {
              v: 1,
              items: [
                {
                  id: 'b2',
                  kind: 'questions',
                  setId: 'qs_1',
                  status: 'open',
                  items: [
                    {
                      id: 'q1',
                      header: 'Language',
                      question: 'Which language?',
                      options: [{ id: 'q1o1', label: 'TypeScript' }],
                      allowOther: true,
                      multi: false,
                    },
                  ],
                },
              ],
            },
          },
        };
        const questionAnswers = {
          sourceMessageId: 'msg-q',
          answers: [{ questionId: 'q1', optionIds: ['q1o1'] }],
        };

        it('stores the composed content and the structured answers', async () => {
          threadsRepo.findById!.mockResolvedValue(mockThread);
          messagesRepo.findById.mockResolvedValue(source);
          messagesRepo.createUserMessageWithinDailyLimit.mockResolvedValue({
            ...mockMessage,
            content: '1. Language: TypeScript',
          });

          await service.createMessage(
            'user-1',
            { threadId: 'thread-1', content: '', questionAnswers },
            '',
          );

          expect(messagesRepo.createUserMessageWithinDailyLimit).toHaveBeenCalledWith(
            'user-1',
            expect.objectContaining({
              content: '1. Language: TypeScript',
              metadata: { questionAnswers },
            }),
            12,
          );
          expect(rabbitMQ.publish).toHaveBeenCalledWith(
            EventPattern.MESSAGE_CREATED,
            expect.objectContaining({ content: '1. Language: TypeScript' }),
          );
        });

        it('refuses a set of another thread before storing anything', async () => {
          threadsRepo.findById!.mockResolvedValue(mockThread);
          messagesRepo.findById.mockResolvedValue({ ...source, threadId: 'thread-2' });

          await expect(
            service.createMessage(
              'user-1',
              { threadId: 'thread-1', content: '', questionAnswers },
              '',
            ),
          ).rejects.toMatchObject({ code: 'QUESTION_SET_NOT_FOUND', status: 404 });
          expect(messagesRepo.createUserMessageWithinDailyLimit).not.toHaveBeenCalled();
        });

        it("reads nothing when the thread is not the caller's", async () => {
          threadsRepo.findById!.mockResolvedValue({ ...mockThread, userId: 'user-2' });

          await expect(
            service.createMessage(
              'user-1',
              { threadId: 'thread-1', content: '', questionAnswers },
              '',
            ),
          ).rejects.toThrow();
          expect(messagesRepo.findById).not.toHaveBeenCalled();
        });
      });

      it('does not look anything up for a turn without quotes', async () => {
        threadsRepo.findById!.mockResolvedValue(mockThread);

        await service.createMessage('user-1', { threadId: 'thread-1', content: 'Hi' }, '');

        expect(messagesRepo.findQuotableInThread).not.toHaveBeenCalled();
      });
    });

    it('rejects creation when the atomic daily message limit is exhausted', async () => {
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.createUserMessageWithinDailyLimit.mockResolvedValue(null);

      await expect(
        service.createMessage('user-1', { threadId: 'thread-1', content: 'Blocked' }, ''),
      ).rejects.toMatchObject({ code: 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED', status: 429 });
      expect(rabbitMQ.publish).not.toHaveBeenCalled();
    });

    it('should preserve AUTO routing even when the thread has a preferred model', async () => {
      threadsRepo.findById!.mockResolvedValue({
        ...mockThread,
        preferredProvider: 'OLLAMA',
        preferredModel: 'gemma4:e4b',
      });
      messagesRepo.create.mockResolvedValue(mockMessage);

      await service.createMessage(
        'user-1',
        { threadId: 'thread-1', content: 'Generate a picture of a lighthouse' },
        '',
      );

      expect(messagesRepo.createUserMessageWithinDailyLimit).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({
          routingMode: 'AUTO',
        }),
        12,
      );
    });

    it('gates normal critic threads on judge, critic, and judge permission', async () => {
      threadsRepo.findById!.mockResolvedValue({
        ...mockThread,
        judgeEnabled: true,
        criticEnabled: true,
        criticModel: 'ANTHROPIC:claude-sonnet-4',
      });
      messagesRepo.create.mockResolvedValue(mockMessage);

      await service.createMessage(
        'user-1',
        { threadId: 'thread-1', content: 'Review this answer' },
        '',
      );

      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requireFeature: ['allowJudgeMode', 'allowCriticReview'],
      });
      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requirePermission: 'JUDGE_USE',
      });
    });

    it('should throw EntityNotFoundException when thread not found', async () => {
      threadsRepo.findById!.mockResolvedValue(null);

      await expect(
        service.createMessage('user-1', { threadId: 'nonexistent', content: 'Hello' }, ''),
      ).rejects.toThrow(EntityNotFoundException);
    });

    it('should throw BusinessException when user does not own thread', async () => {
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await expect(
        service.createMessage('other-user', { threadId: 'thread-1', content: 'Hello' }, ''),
      ).rejects.toThrow(BusinessException);
    });
  });

  describe('getMessages', () => {
    it('should return cursor-paginated messages', async () => {
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.findByThreadId.mockResolvedValue([mockMessage]);
      messagesRepo.countByThreadId.mockResolvedValue(1);

      const result = await service.getMessages('thread-1', 'user-1', {
        limit: 50,
      });

      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
      expect(result.meta.limit).toBe(50);
      // A short page (fewer rows than the limit) is certain there is nothing
      // older left, regardless of how large `total` is.
      expect(result.meta.nextBefore).toBeNull();
    });

    it('forwards the before cursor to the repository unchanged', async () => {
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.findByThreadId.mockResolvedValue([mockMessage]);
      messagesRepo.countByThreadId.mockResolvedValue(2);

      await service.getMessages('thread-1', 'user-1', { before: 'msg-cursor', limit: 50 });

      expect(messagesRepo.findByThreadId).toHaveBeenCalledWith('thread-1', 'msg-cursor', 50);
    });

    it('sets nextBefore to the oldest returned message id when a full page comes back', async () => {
      threadsRepo.findById!.mockResolvedValue(mockThread);
      const oldest = { ...mockMessage, id: 'msg-oldest-in-page' };
      messagesRepo.findByThreadId.mockResolvedValue([mockMessage, oldest]);
      messagesRepo.countByThreadId.mockResolvedValue(10);

      const result = await service.getMessages('thread-1', 'user-1', { limit: 2 });

      // A full page might still be the last one — the caller finds out for
      // certain only when a fetch with this cursor comes back short.
      expect(result.meta.nextBefore).toBe('msg-oldest-in-page');
    });

    it('should throw EntityNotFoundException when thread not found', async () => {
      threadsRepo.findById!.mockResolvedValue(null);

      await expect(service.getMessages('nonexistent', 'user-1', { limit: 50 })).rejects.toThrow(
        EntityNotFoundException,
      );
    });
  });

  describe('getMessage', () => {
    it('should return message when found and user owns thread', async () => {
      messagesRepo.findById.mockResolvedValue(mockMessage);
      threadsRepo.findById!.mockResolvedValue(mockThread);

      const result = await service.getMessage('msg-1', 'user-1');

      expect(result).toEqual(mockMessage);
    });

    it('should throw EntityNotFoundException when message not found', async () => {
      messagesRepo.findById.mockResolvedValue(null);

      await expect(service.getMessage('nonexistent', 'user-1')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('should throw BusinessException when user does not own thread', async () => {
      messagesRepo.findById.mockResolvedValue(mockMessage);
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await expect(service.getMessage('msg-1', 'other-user')).rejects.toThrow(BusinessException);
    });

    it('should throw EntityNotFoundException when thread not found for message', async () => {
      messagesRepo.findById.mockResolvedValue(mockMessage);
      threadsRepo.findById!.mockResolvedValue(null);

      await expect(service.getMessage('msg-1', 'user-1')).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('regenerateMessage', () => {
    it('should publish regeneration event and return message', async () => {
      const replaceRun = vi.fn(async () => {});
      Object.assign(service, {
        streamCancellation: { forgetCarriedStop: vi.fn(async () => {}), replaceRun },
      });
      messagesRepo.findById.mockResolvedValue(mockMessage);
      threadsRepo.findById!.mockResolvedValue(mockThread);

      const result = await service.regenerateMessage('msg-1', 'user-1');

      expect(result).toEqual(mockMessage);
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({
          messageId: 'msg-1',
          threadId: 'thread-1',
          userId: 'user-1',
          regenerate: true,
        }),
      );
      expect(replaceRun).toHaveBeenCalledWith('thread-1');
    });

    it('stores the chosen save mode on the re-run user message before publishing', async () => {
      messagesRepo.findById.mockResolvedValue({ ...mockMessage, metadata: { fileIds: ['f1'] } });
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await service.regenerateMessage('msg-1', 'user-1', { contextSaveMode: 'AUTO' });

      expect(messagesRepo.updateMetadata).toHaveBeenCalledWith('msg-1', {
        fileIds: ['f1'],
        contextSaveMode: 'AUTO',
      });
      expect(messagesRepo.updateMetadata.mock.invocationCallOrder[0]).toBeLessThan(
        (rabbitMQ.publish as Mock).mock.invocationCallOrder[0] ?? 0,
      );
    });

    it('re-routes with AUTO when asked, forcing no model even on a pinned thread', async () => {
      messagesRepo.findById.mockResolvedValue(mockMessage);
      threadsRepo.findById!.mockResolvedValue({
        ...mockThread,
        preferredProvider: 'OPENAI',
        preferredModel: 'gpt-5',
      });

      await service.regenerateMessage('msg-1', 'user-1', { routingMode: 'AUTO' });

      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({
          routingMode: 'AUTO',
          forcedProvider: undefined,
          forcedModel: undefined,
        }),
      );
    });

    it('answers again with a chosen model after the same plan check as a new message', async () => {
      messagesRepo.findById.mockResolvedValue(mockMessage);
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await service.regenerateMessage('msg-1', 'user-1', {
        routingMode: 'MANUAL_MODEL',
        provider: 'ANTHROPIC',
        model: 'claude-opus-5',
      });

      expect(assertCanSendMessage).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({ provider: 'ANTHROPIC', model: 'claude-opus-5' }),
      );
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({
          routingMode: 'MANUAL_MODEL',
          forcedProvider: 'ANTHROPIC',
          forcedModel: 'claude-opus-5',
        }),
      );
    });

    it('refuses a model the plan forbids before publishing anything', async () => {
      messagesRepo.findById.mockResolvedValue(mockMessage);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      assertCanSendMessage.mockRejectedValueOnce(new Error('PLAN_MODEL_NOT_ALLOWED'));

      await expect(
        service.regenerateMessage('msg-1', 'user-1', {
          routingMode: 'MANUAL_MODEL',
          provider: 'ANTHROPIC',
          model: 'claude-opus-5',
        }),
      ).rejects.toThrow('PLAN_MODEL_NOT_ALLOWED');
      expect(rabbitMQ.publish).not.toHaveBeenCalled();
    });

    it("carries the plan's access mode on the event, like a new message does", async () => {
      messagesRepo.findById.mockResolvedValue(mockMessage);
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await service.regenerateMessage('msg-1', 'user-1');

      const publishCalls = vi.mocked(rabbitMQ.publish)?.mock.calls ?? [];
      const [, event] =
        publishCalls.find(([pattern]) => pattern === EventPattern.MESSAGE_CREATED) ?? [];
      expect(event).toHaveProperty('allowedModels');
      expect(event).toHaveProperty('modelAccessMode');
    });

    it('gates regeneration when critic review is enabled on the thread', async () => {
      messagesRepo.findById.mockResolvedValue(mockMessage);
      threadsRepo.findById!.mockResolvedValue({
        ...mockThread,
        judgeEnabled: true,
        criticEnabled: true,
        criticModel: 'ANTHROPIC:claude-sonnet-4',
      });

      await service.regenerateMessage('msg-1', 'user-1');

      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requireFeature: ['allowJudgeMode', 'allowCriticReview'],
      });
      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requirePermission: 'JUDGE_USE',
      });
    });

    it('should throw EntityNotFoundException when message not found', async () => {
      messagesRepo.findById.mockResolvedValue(null);

      await expect(service.regenerateMessage('nonexistent', 'user-1')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('should throw EntityNotFoundException when thread not found', async () => {
      messagesRepo.findById.mockResolvedValue(mockMessage);
      threadsRepo.findById!.mockResolvedValue(null);

      await expect(service.regenerateMessage('msg-1', 'user-1')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('should throw BusinessException when user does not own thread', async () => {
      messagesRepo.findById.mockResolvedValue(mockMessage);
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await expect(service.regenerateMessage('msg-1', 'other-user')).rejects.toThrow(
        BusinessException,
      );
    });
  });

  describe('executeVerify', () => {
    it('should delegate to verifierManager.executeVerify', async () => {
      const mockResult = { messageId: 'msg-v-1', threadId: 'thread-v-1' };
      const verifierManager = { executeVerify: vi.fn().mockResolvedValue(mockResult) };
      const localService = new ChatMessagesService(
        messagesRepo as unknown as ChatMessagesRepository,
        threadsRepo as unknown as ChatThreadsRepository,
        executionManager as unknown as ChatExecutionManager,
        contextAssembly as unknown as ContextAssemblyManager,
        { executeParallel: vi.fn() } as unknown as ParallelExecutionManager,
        { executeConsensus: vi.fn() } as unknown as ConsensusExecutionManager,
        { executeEscalationChain: vi.fn() } as unknown as EscalationChainManager,
        { executeRepair: vi.fn() } as unknown as AnswerRepairManager,
        { executeDecomposition: vi.fn() } as unknown as TaskDecompositionManager,
        { executeBestOfN: vi.fn() } as unknown as BestOfNManager,
        { executeCostEnsemble: vi.fn() } as unknown as CostEnsembleManager,
        verifierManager as unknown as VerifierManager,
        { executePipeline: vi.fn() } as unknown as PipelineManager,
        { executeRolePack: vi.fn() } as unknown as RolePackManager,
        {
          emitRequestAccepted: vi.fn(),
          emitCompletion: vi.fn(),
        } as unknown as ChatStreamService,
        { render: vi.fn().mockReturnValue(0) } as unknown as RouterTraceStreamService,
        rabbitMQ as unknown as RabbitMQService,
        { write: vi.fn(), getByMessageId: vi.fn() } as unknown as ConstructorParameters<
          typeof ChatMessagesService
        >[17],
        {
          assertCanSendMessage: vi.fn(),
          assertResearchAccess: vi.fn(),
          hasResearchAccess: vi.fn().mockResolvedValue(true),
          hasPlanFeatureFor: vi.fn().mockResolvedValue(true),
          allowedAutomaticModels: vi.fn(async (_userId: string, models: unknown[]) => models),
          recordUsage: vi.fn(),
        } as unknown as ConstructorParameters<typeof ChatMessagesService>[18],
        { tryHandleRouted: vi.fn().mockResolvedValue(false) } as unknown as ConstructorParameters<
          typeof ChatMessagesService
        >[19],
        { run: vi.fn().mockResolvedValue(null) } as unknown as ConstructorParameters<
          typeof ChatMessagesService
        >[20],
        {
          reset: vi.fn().mockResolvedValue(undefined),
          append: vi.fn().mockResolvedValue(undefined),
          read: vi.fn().mockResolvedValue([]),
        } as unknown as ConstructorParameters<typeof ChatMessagesService>[21],
      );

      const result = await localService.executeVerify(
        'user-1',
        {
          content: 'test',
          maxRevisions: 1,
        },
        '',
      );

      expect(verifierManager.executeVerify).toHaveBeenCalledWith(
        'user-1',
        {
          content: 'test',
          maxRevisions: 1,
        },
        '',
      );
      expect(result).toEqual(mockResult);
    });
  });

  describe('per-page RBAC gates for the 9 orchestration labs', () => {
    // Every orchestration entry point used to have NO backend access check at
    // all (only executeVerify checked ROUTER_USE) — the frontend route guard
    // was the only thing hiding these pages. Each now asserts its own
    // permission + plan feature before doing any work, matching the pattern
    // /chat/compare already used (assertCompareAccess).
    beforeEach(() => {
      threadsRepo.findById!.mockResolvedValue(mockThread);
    });

    it('refuses a lab whose connector model fails the gate, before anything is stored', async () => {
      assertCanUseLabModel.mockRejectedValue(new Error('PAYG_MODEL_UNPRICED'));
      threadsRepo.create = vi.fn();

      await expect(
        service.executeBestOfN(
          'user-1',
          { content: 'question', n: 2, models: ['OPENAI:gpt-5'] },
          '',
        ),
      ).rejects.toThrow('PAYG_MODEL_UNPRICED');

      expect(assertCanUseLabModel).toHaveBeenCalledWith(
        'user-1',
        { provider: 'OPENAI', model: 'gpt-5', role: 'ANSWER' },
        expect.any(Number),
        true,
      );
      expect(threadsRepo.create).not.toHaveBeenCalled();
      expect(messagesRepo.create).not.toHaveBeenCalled();
    });

    it('holds a lab run to the plan daily message limit', async () => {
      messagesRepo.countUserMessagesToday!.mockResolvedValue(12);
      threadsRepo.create = vi.fn();

      await expect(
        service.executeVerify('user-1', { content: 'question', maxRevisions: 1 }, ''),
      ).rejects.toMatchObject({ code: 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED' });
      expect(threadsRepo.create).not.toHaveBeenCalled();
    });

    it('createConsensusMessage requires CONSENSUS_MODE_USE + allowConsensusMode', async () => {
      await service.createConsensusMessage(
        'user-1',
        {
          threadId: 'thread-1',
          content: 'compare these',
          models: [
            { provider: 'OPENAI', model: 'gpt-4o' },
            { provider: 'ANTHROPIC', model: 'claude-sonnet-4' },
          ],
        },
        '',
      );
      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requirePermission: 'CONSENSUS_MODE_USE',
        requireFeature: 'allowConsensusMode',
      });
    });

    it('createEscalationChainMessage requires ESCALATION_CHAIN_USE + allowEscalationChain', async () => {
      await service.createEscalationChainMessage(
        'user-1',
        {
          threadId: 'thread-1',
          content: 'escalate this',
          chain: [
            { provider: 'OPENAI', model: 'gpt-4o-mini' },
            { provider: 'ANTHROPIC', model: 'claude-sonnet-4' },
          ],
        },
        '',
      );
      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requirePermission: 'ESCALATION_CHAIN_USE',
        requireFeature: 'allowEscalationChain',
      });
    });

    it('createRepairMessage requires REPAIR_LAB_USE + allowRepairLab', async () => {
      await service.createRepairMessage(
        'user-1',
        {
          threadId: 'thread-1',
          content: 'repair this answer',
          repairTypes: [RepairType.COMPLETENESS],
        },
        '',
      );
      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requirePermission: 'REPAIR_LAB_USE',
        requireFeature: 'allowRepairLab',
      });
    });

    it('executeDecomposition requires TASK_DECOMPOSER_USE + allowTaskDecomposer', async () => {
      await service.executeDecomposition(
        'user-1',
        { threadId: 'thread-1', content: 'break this task down into steps', maxSubTasks: 3 },
        '',
      );
      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requirePermission: 'TASK_DECOMPOSER_USE',
        requireFeature: 'allowTaskDecomposer',
      });
    });

    it('executeBestOfN requires BEST_OF_N_USE + allowBestOfN', async () => {
      await service.executeBestOfN(
        'user-1',
        { threadId: 'thread-1', content: 'generate candidates', n: 3 },
        '',
      );
      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requirePermission: 'BEST_OF_N_USE',
        requireFeature: 'allowBestOfN',
      });
    });

    it('executeCostEnsemble requires COST_ENSEMBLE_USE + allowCostEnsemble', async () => {
      await service.executeCostEnsemble(
        'user-1',
        { threadId: 'thread-1', content: 'answer cheaply' },
        '',
      );
      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requirePermission: 'COST_ENSEMBLE_USE',
        requireFeature: 'allowCostEnsemble',
      });
    });

    it('executeVerify requires VERIFIER_USE + allowVerifier (no longer ROUTER_USE)', async () => {
      await service.executeVerify('user-1', { content: 'verify this', maxRevisions: 1 }, '');
      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requirePermission: 'VERIFIER_USE',
        requireFeature: 'allowVerifier',
      });
    });

    it('executePipeline requires PIPELINE_LAB_USE + allowPipelineLab', async () => {
      await service.executePipeline(
        'user-1',
        { threadId: 'thread-1', content: 'run the pipeline', template: 'analyze-reason-format' },
        '',
      );
      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requirePermission: 'PIPELINE_LAB_USE',
        requireFeature: 'allowPipelineLab',
      });
    });

    it('executeRolePack requires ROLE_PACK_USE + allowRolePack', async () => {
      await service.executeRolePack(
        'user-1',
        { threadId: 'thread-1', content: 'assemble the role pack', pack: 'coding-team' },
        '',
      );
      expect(assertCanSendMessage).toHaveBeenCalledWith('user-1', {
        requirePermission: 'ROLE_PACK_USE',
        requireFeature: 'allowRolePack',
      });
    });

    it('rejects createConsensusMessage before touching the thread or the manager when access is denied', async () => {
      assertCanSendMessage.mockRejectedValueOnce(
        new BusinessException(
          'You do not have permission to perform this action',
          'INSUFFICIENT_PERMISSIONS',
          403,
        ),
      );

      await expect(
        service.createConsensusMessage(
          'user-1',
          {
            threadId: 'thread-1',
            content: 'compare these',
            models: [
              { provider: 'OPENAI', model: 'gpt-4o' },
              { provider: 'ANTHROPIC', model: 'claude-sonnet-4' },
            ],
          },
          '',
        ),
      ).rejects.toThrow(BusinessException);
      expect(threadsRepo.findById).not.toHaveBeenCalled();
    });
  });

  describe('routing refusal code on message.routed', () => {
    type Parser = { parseMessageRoutedPayload: (data: unknown) => Record<string, unknown> | null };
    const wire = {
      messageId: 'message-1',
      threadId: 'thread-1',
      selectedProvider: 'UNAVAILABLE',
      selectedModel: 'NONE',
      routingMode: 'AUTO',
    };
    const parse = (data: unknown): Record<string, unknown> | null =>
      (service as unknown as Parser).parseMessageRoutedPayload(data);

    it('carries the code routing published', () => {
      const parsed = parse({ ...wire, routingRefusalCode: 'MODEL_NOT_ALLOWED_FOR_PLAN' });

      expect(parsed?.['routingRefusalCode']).toBe('MODEL_NOT_ALLOWED_FOR_PLAN');
    });

    it('carries none when routing sent none, or sent a non-string', () => {
      expect(parse(wire)).not.toHaveProperty('routingRefusalCode');
      expect(parse({ ...wire, routingRefusalCode: 7 })).not.toHaveProperty('routingRefusalCode');
    });
  });

  describe('AUTO research in the labs on a plan without research', () => {
    // research-service refuses such a plan (PLAN_FEATURE_DISABLED), so a lab on AUTO must not
    // call it: it runs without research and shows no research-failed warning.
    type LabMocks = Record<string, Record<string, Mock>>;
    const mocks = (): LabMocks => service as unknown as LabMocks;
    const researchGate = (): Mock => mocks()['accessControlService']?.['hasResearchAccess'] as Mock;
    const base = { threadId: 'thread-1', content: 'latest news today' };
    const auto = { ...base, researchMode: ResearchMode.AUTO };
    const dtoLabs = [
      ['createRepairMessage', 'answerRepairManager', 'executeRepair'],
      ['executeDecomposition', 'taskDecompositionManager', 'executeDecomposition'],
      ['executeBestOfN', 'bestOfNManager', 'executeBestOfN'],
      ['executeCostEnsemble', 'costEnsembleManager', 'executeCostEnsemble'],
      ['executeVerify', 'verifierManager', 'executeVerify'],
      ['executePipeline', 'pipelineManager', 'executePipeline'],
      ['executeRolePack', 'rolePackManager', 'executeRolePack'],
    ] as const;
    const runLab = (method: string, dto: unknown): Promise<unknown> => {
      const target = service as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
      return (target[method] as (...args: unknown[]) => Promise<unknown>).call(
        service,
        'user-1',
        dto,
        'token',
      );
    };

    beforeEach(() => {
      threadsRepo.findById!.mockResolvedValue(mockThread);
    });

    it.each(dtoLabs)('%s runs with research NONE', async (method, manager, run) => {
      researchGate().mockResolvedValue(false);

      await runLab(method, auto);

      expect(mocks()[manager]?.[run]).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({ researchMode: ResearchMode.NONE }),
        'token',
      );
    });

    it.each(dtoLabs)('%s keeps AUTO when the plan has research', async (method, manager, run) => {
      await runLab(method, auto);

      expect(mocks()[manager]?.[run]).toHaveBeenCalledWith('user-1', auto, 'token');
    });

    it('consensus runs with research NONE', async () => {
      researchGate().mockResolvedValue(false);

      await runLab('createConsensusMessage', {
        ...auto,
        models: [
          { provider: 'OPENAI', model: 'gpt-4o' },
          { provider: 'ANTHROPIC', model: 'claude-sonnet-4' },
        ],
      });

      const args = mocks()['consensusExecutionManager']?.['executeConsensus']?.mock.calls[0];
      expect(args?.[5]).toBe(ResearchMode.NONE);
    });

    it('an escalation chain runs with research NONE', async () => {
      researchGate().mockResolvedValue(false);

      await runLab('createEscalationChainMessage', {
        ...base,
        chain: [
          { provider: 'OPENAI', model: 'gpt-4o-mini', researchMode: ResearchMode.AUTO },
          { provider: 'ANTHROPIC', model: 'claude-sonnet-4' },
        ],
      });

      const args = mocks()['escalationChainManager']?.['executeEscalationChain']?.mock.calls[0];
      expect(args?.[5]).toBe(ResearchMode.NONE);
    });

    describe('compare', () => {
      const lanes = [
        { provider: 'OPENAI', model: 'gpt-4o' },
        { provider: 'ANTHROPIC', model: 'claude-sonnet-4' },
      ];
      const compare = (researchMode?: ResearchMode): Promise<unknown> =>
        runLab('createParallelMessage', {
          ...base,
          models: lanes,
          ...(researchMode === undefined ? {} : { researchMode }),
        });
      const passedResearch = (): unknown =>
        (
          mocks()['parallelExecutionManager']?.['executeParallel']?.mock.calls[0]?.[7] as
            { mode?: ResearchMode } | undefined
        )?.mode;
      // A plan without research, as the real gate answers it: asking for the feature is refused.
      const planWithoutResearch = (): void => {
        researchGate().mockResolvedValue(false);
        assertCanSendMessage.mockImplementation(
          async (_userId: string, options: { requireFeature?: string[] } = {}) => {
            if (options.requireFeature?.includes('allowResearchMode') === true) {
              throw new BusinessException('Plan lacks research', 'PLAN_FEATURE_DISABLED', 403);
            }
          },
        );
      };

      it('runs without research on AUTO when the plan has none', async () => {
        planWithoutResearch();

        await compare(ResearchMode.AUTO);

        expect(passedResearch()).toBe(ResearchMode.NONE);
        for (const [, options] of assertCanSendMessage.mock.calls) {
          expect(options).not.toMatchObject({ requirePermission: 'RESEARCH_USE' });
        }
      });

      it('keeps AUTO when the plan has research', async () => {
        await compare(ResearchMode.AUTO);

        expect(passedResearch()).toBe(ResearchMode.AUTO);
      });

      it('still refuses an explicit research request without access, before anything runs', async () => {
        planWithoutResearch();

        await expect(compare(ResearchMode.SEARCH)).rejects.toMatchObject({
          code: 'PLAN_FEATURE_DISABLED',
        });
        expect(mocks()['parallelExecutionManager']?.['executeParallel']).not.toHaveBeenCalled();
      });

      it('does not read the research plan with research off', async () => {
        await compare();

        expect(researchGate()).not.toHaveBeenCalled();
      });
    });

    describe('on a local-only thread (2026-11-30)', () => {
      const cloud = [
        { provider: 'OPENAI', model: 'gpt-4o' },
        { provider: 'local-ollama', model: 'gemma3:4b' },
      ];
      const local = [
        { provider: 'local-ollama', model: 'gemma3:4b' },
        { provider: 'local-llamacpp', model: 'phi-4-mini:Q4_K_M' },
      ];
      const cloudRuns = [
        ['createParallelMessage', 'parallelExecutionManager', 'executeParallel', { models: cloud }],
        [
          'createParallelMessage',
          'parallelExecutionManager',
          'executeParallel',
          { models: local, judgeEnabled: true, judgeModel: 'ANTHROPIC:claude-sonnet-4' },
        ],
        [
          'createParallelMessage',
          'parallelExecutionManager',
          'executeParallel',
          { models: [local[0], { provider: 'local-ollama', model: 'kimi-k2.6:cloud' }] },
        ],
        [
          'createConsensusMessage',
          'consensusExecutionManager',
          'executeConsensus',
          { models: cloud },
        ],
        [
          'createEscalationChainMessage',
          'escalationChainManager',
          'executeEscalationChain',
          { chain: cloud },
        ],
        [
          'createRepairMessage',
          'answerRepairManager',
          'executeRepair',
          { targetProvider: 'OPENAI', targetModel: 'gpt-4o' },
        ],
        [
          'executeDecomposition',
          'taskDecompositionManager',
          'executeDecomposition',
          { requestedProvider: 'GEMINI', requestedModel: 'gemini-2.5-flash' },
        ],
        ['executeBestOfN', 'bestOfNManager', 'executeBestOfN', { models: ['OPENAI:gpt-4o'] }],
        [
          'executeCostEnsemble',
          'costEnsembleManager',
          'executeCostEnsemble',
          { requestedProvider: 'OLLAMA', requestedModel: 'gpt-oss:120b' },
        ],
        [
          'executeVerify',
          'verifierManager',
          'executeVerify',
          { requestedProvider: 'OPENAI', requestedModel: 'gpt-4o' },
        ],
        [
          'executePipeline',
          'pipelineManager',
          'executePipeline',
          { template: 'custom', customStages: [{ name: 's', model: 'OPENAI:gpt-4o' }] },
        ],
        [
          'executeRolePack',
          'rolePackManager',
          'executeRolePack',
          { requestedProvider: 'ANTHROPIC', requestedModel: 'claude-sonnet-4' },
        ],
      ] as const;
      const localThread = (routingMode: string): void => {
        threadsRepo.findById!.mockResolvedValue({ ...mockThread, routingMode });
      };

      it.each(['LOCAL_ONLY', 'PRIVACY_FIRST'])(
        'a %s thread refuses a cloud model in every lab before anything runs',
        async (mode) => {
          localThread(mode);

          for (const [method, manager, run, extra] of cloudRuns) {
            await expect(runLab(method, { ...base, ...extra })).rejects.toMatchObject({
              code: 'LOCAL_ONLY_CLOUD_MODEL_BLOCKED',
              status: 409,
            });
            expect(mocks()[manager]?.[run]).not.toHaveBeenCalled();
          }
        },
      );

      it('runs local models inside a scope that allows no cloud model at all', async () => {
        localThread('LOCAL_ONLY');
        const seen: unknown[] = [];
        for (const [manager, run] of [
          ['parallelExecutionManager', 'executeParallel'],
          ['consensusExecutionManager', 'executeConsensus'],
          ['bestOfNManager', 'executeBestOfN'],
        ] as const) {
          mocks()[manager]?.[run]?.mockImplementation(async () => {
            seen.push(currentLocalOnlyTurn());
            return {};
          });
        }

        await runLab('createParallelMessage', { ...base, models: local });
        await runLab('createConsensusMessage', { ...base, models: local });
        await runLab('executeBestOfN', { ...base, models: ['gemma3:4b'] });

        expect(seen).toEqual([
          { allowedAnswerTargets: new Set() },
          { allowedAnswerTargets: new Set() },
          { allowedAnswerTargets: new Set() },
        ]);
      });

      it('leaves another thread with cloud models alone', async () => {
        localThread('AUTO');

        await runLab('createConsensusMessage', { ...base, models: cloud });

        expect(mocks()['consensusExecutionManager']?.['executeConsensus']).toHaveBeenCalled();
      });

      it("never reads another user's thread mode as a refusal", async () => {
        threadsRepo.findById!.mockResolvedValue({
          ...mockThread,
          userId: 'someone-else',
          routingMode: 'LOCAL_ONLY',
        });

        // Refused as not theirs, which says nothing about how that thread is set up.
        await expect(
          runLab('executeVerify', {
            ...base,
            requestedProvider: 'OPENAI',
            requestedModel: 'gpt-4o',
          }),
        ).rejects.toMatchObject({ code: 'FORBIDDEN_THREAD_ACCESS' });
        expect(mocks()['verifierManager']?.['executeVerify']).not.toHaveBeenCalled();
      });

      it('refuses a privacy-first thread with no local model with the privacy message', async () => {
        localThread('PRIVACY_FIRST');
        mocks()['accessControlService']?.['listLocalModels']?.mockResolvedValue({
          privacyFirstAvailable: false,
          models: [],
        });

        await expect(runLab('executeVerify', { ...base })).rejects.toMatchObject({
          code: 'PRIVACY_FIRST_NO_LOCAL_MODEL',
          status: 409,
          messageKey: 'chat.errors.privacyFirstNoLocalModel',
        });
        expect(mocks()['verifierManager']?.['executeVerify']).not.toHaveBeenCalled();
      });

      it('does not ask for local models on a LOCAL_ONLY thread', async () => {
        localThread('LOCAL_ONLY');

        await runLab('executeVerify', { ...base });

        expect(mocks()['accessControlService']?.['listLocalModels']).not.toHaveBeenCalled();
      });

      it('checks every local pick is installed and on the plan before the lab runs', async () => {
        localThread('LOCAL_ONLY');

        await runLab('createConsensusMessage', { ...base, models: local });

        const check = mocks()['accessControlService']?.['assertCanUsePickedLocalModel'];
        expect(check?.mock.calls).toMatchObject(local.map((pick) => ['user-1', pick]));
      });
    });

    describe('pasted internal links (ADR-233)', () => {
      const pasted = 'open http://127.0.0.1/';
      const report = vi.fn().mockResolvedValue(undefined);
      beforeEach(() => {
        report.mockClear();
        (service as unknown as { pastedLinkAbuse: unknown }).pastedLinkAbuse = { report };
      });

      it('a lab with research on reports the typed text', async () => {
        await runLab('executeVerify', { ...auto, content: pasted });

        expect(report).toHaveBeenCalledWith({
          userId: 'user-1',
          content: pasted,
          researchMode: ResearchMode.AUTO,
        });
      });

      it('a lab with research off opens nothing, so it reports nothing', async () => {
        await runLab('executeVerify', { ...base, content: pasted });

        expect(report).not.toHaveBeenCalled();
      });

      it('an escalation chain uses the research mode of its steps', async () => {
        await runLab('createEscalationChainMessage', {
          ...base,
          content: pasted,
          chain: [{ provider: 'OPENAI', model: 'gpt-4o-mini', researchMode: ResearchMode.SEARCH }],
        });

        expect(report).toHaveBeenCalledWith(
          expect.objectContaining({ researchMode: ResearchMode.SEARCH }),
        );
      });

      it('a chat send reports what was typed with the research mode it was sent with', async () => {
        messagesRepo.create.mockResolvedValue(mockMessage);

        await service.createMessage('user-1', { threadId: 'thread-1', content: pasted }, '');

        expect(report).toHaveBeenCalledWith({
          userId: 'user-1',
          content: pasted,
          researchMode: undefined,
        });
      });
    });

    it('does not read the plan for a lab with research off', async () => {
      await runLab('executeVerify', { ...base, maxRevisions: 1 });

      expect(researchGate()).not.toHaveBeenCalled();
    });
  });

  describe('getMessages - edge cases', () => {
    it('should throw BusinessException when user does not own thread', async () => {
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await expect(service.getMessages('thread-1', 'other-user', { limit: 50 })).rejects.toThrow(
        BusinessException,
      );
    });

    it('reports total regardless of how many pages the cursor still has left', async () => {
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.findByThreadId.mockResolvedValue([mockMessage]);
      messagesRepo.countByThreadId.mockResolvedValue(75);

      const result = await service.getMessages('thread-1', 'user-1', { limit: 20 });

      expect(result.meta.total).toBe(75);
      // One row on a 20-row page is short, so this is certainly the last page.
      expect(result.meta.nextBefore).toBeNull();
    });
  });

  describe('setFeedback', () => {
    it('publishes a feedback learning event after storing feedback', async () => {
      const assistantMessage = {
        ...mockMessage,
        role: 'ASSISTANT' as const,
        provider: 'ANTHROPIC',
        model: 'claude-sonnet-4',
        routingMode: 'AUTO' as const,
        routerModel: 'qwen3:1.7b',
        metadata: {
          sourceMessageId: 'user-msg-1',
          judgeDecision: 'ACCEPT',
          judgeConfidence: 0.91,
        },
      };
      messagesRepo.findById.mockResolvedValue(assistantMessage);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.updateFeedback.mockResolvedValue({
        ...assistantMessage,
        feedback: 'positive',
      });

      await service.setFeedback('user-1', assistantMessage.id, 'positive');

      expect(messagesRepo.updateFeedback).toHaveBeenCalledWith('msg-1', 'positive');
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_FEEDBACK_SET,
        expect.objectContaining({
          messageId: 'msg-1',
          threadId: 'thread-1',
          feedback: 'positive',
          routingMessageId: 'user-msg-1',
          provider: 'ANTHROPIC',
          model: 'claude-sonnet-4',
        }),
      );
    });
  });

  describe('editAndRerunMessage', () => {
    const editable = { ...mockMessage, role: 'USER' as const, content: 'first draft' };

    it('stores the chosen save mode on the message BEFORE the re-run event goes out', async () => {
      messagesRepo.findById.mockResolvedValue({
        ...editable,
        originalContent: null,
        metadata: { fileIds: ['f1'] },
      });
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await service.editAndRerunMessage('msg-1', 'user-1', 'second draft', 'AUTO');

      expect(messagesRepo.updateMetadata).toHaveBeenCalledWith('msg-1', {
        fileIds: ['f1'],
        contextSaveMode: 'AUTO',
      });
      expect(messagesRepo.updateMetadata.mock.invocationCallOrder[0]).toBeLessThan(
        (rabbitMQ.publish as Mock).mock.invocationCallOrder[0] ?? 0,
      );
    });

    it('leaves the metadata alone when no save mode is sent', async () => {
      messagesRepo.findById.mockResolvedValue({ ...editable, originalContent: null });
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await service.editAndRerunMessage('msg-1', 'user-1', 'second draft');

      expect(messagesRepo.updateMetadata).not.toHaveBeenCalled();
    });

    it('replaces the text, keeps the first version, and runs the thread again', async () => {
      messagesRepo.findById.mockResolvedValue({ ...editable, originalContent: null });
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await service.editAndRerunMessage('msg-1', 'user-1', 'second draft');

      // The original is written on the FIRST edit only, so the prompt an
      // assistant answer was actually given stays checkable.
      expect(messagesRepo.replaceContent).toHaveBeenCalledWith(
        'msg-1',
        'second draft',
        'first draft',
      );
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({ messageId: 'msg-1', content: 'second draft', regenerate: true }),
      );
    });

    it('checks the plan BEFORE rewriting or deleting anything (ADR-132)', async () => {
      // A refused edit used to be impossible to refuse in time: the thread
      // below the message was already gone when routing met the restricted plan.
      messagesRepo.findById.mockResolvedValue({ ...editable, originalContent: null });
      threadsRepo.findById!.mockResolvedValue(mockThread);
      assertCanSendMessage.mockRejectedValueOnce(new Error('QUOTA_DAILY_EXCEEDED'));

      await expect(service.editAndRerunMessage('msg-1', 'user-1', 'second draft')).rejects.toThrow(
        'QUOTA_DAILY_EXCEEDED',
      );
      expect(messagesRepo.replaceContent).not.toHaveBeenCalled();
      expect(messagesRepo.deleteCreatedAfter).not.toHaveBeenCalled();
      expect(rabbitMQ.publish).not.toHaveBeenCalled();
    });

    it("carries the plan's access mode on the re-run event", async () => {
      messagesRepo.findById.mockResolvedValue({ ...editable, originalContent: null });
      threadsRepo.findById!.mockResolvedValue(mockThread);
      assertCanSendMessage.mockResolvedValueOnce({
        isAdmin: false,
        plan: { limits: { messagesPerDay: 12 } },
        allowedModels: [],
        modelAccessMode: 'ALLOW_ALL',
      });

      await service.editAndRerunMessage('msg-1', 'user-1', 'second draft');

      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({ modelAccessMode: 'ALLOW_ALL' }),
      );
    });

    it('does not overwrite the original on a second edit', async () => {
      messagesRepo.findById.mockResolvedValue({
        ...editable,
        content: 'second draft',
        originalContent: 'first draft',
      });
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await service.editAndRerunMessage('msg-1', 'user-1', 'third draft');

      expect(messagesRepo.replaceContent).toHaveBeenCalledWith('msg-1', 'third draft', null);
    });

    it('deletes everything below the edited message', async () => {
      // Those were answers to a question that no longer exists. Leaving them
      // would attach an answer to something nobody asked.
      messagesRepo.findById.mockResolvedValue({ ...editable, originalContent: null });
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await service.editAndRerunMessage('msg-1', 'user-1', 'second draft');

      expect(messagesRepo.deleteCreatedAfter).toHaveBeenCalledWith('thread-1', editable.createdAt);
    });

    it('refuses to edit an assistant turn', async () => {
      // A transcript that can be made to claim a model said something it did
      // not is the one thing a chat log has to be trusted about.
      messagesRepo.findById.mockResolvedValue({ ...mockMessage, role: 'ASSISTANT' as const });
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await expect(service.editAndRerunMessage('msg-1', 'user-1', 'rewritten')).rejects.toThrow(
        BusinessException,
      );
      expect(messagesRepo.replaceContent).not.toHaveBeenCalled();
      expect(messagesRepo.deleteCreatedAfter).not.toHaveBeenCalled();
    });

    it('refuses an edit that changes nothing', async () => {
      // Otherwise a stray click would delete the rest of the thread and spend
      // tokens re-running a prompt that did not change.
      messagesRepo.findById.mockResolvedValue({ ...editable, originalContent: null });
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await expect(
        service.editAndRerunMessage('msg-1', 'user-1', '  first draft  '),
      ).rejects.toThrow(BusinessException);
      expect(messagesRepo.deleteCreatedAfter).not.toHaveBeenCalled();
    });

    it('refuses to edit a message in a thread owned by someone else', async () => {
      messagesRepo.findById.mockResolvedValue({ ...editable, originalContent: null });
      threadsRepo.findById!.mockResolvedValue({ ...mockThread, userId: 'someone-else' });

      await expect(
        service.editAndRerunMessage('msg-1', 'user-1', 'second draft'),
      ).rejects.toThrow();
      expect(messagesRepo.replaceContent).not.toHaveBeenCalled();
    });

    it('reports a missing message rather than silently doing nothing', async () => {
      messagesRepo.findById.mockResolvedValue(null);

      await expect(service.editAndRerunMessage('nope', 'user-1', 'x')).rejects.toThrow(
        EntityNotFoundException,
      );
    });
  });

  describe('regenerateMessage target resolution', () => {
    // The regenerate button is rendered only on assistant bubbles, so the id
    // that arrives here is an ASSISTANT row. Routing looks the published id up
    // with `role === 'USER'`; publishing the assistant id made that lookup
    // throw before the guarded region, so the run produced no answer, no error
    // row and no terminal stream frame — the reported "it gets stuck".
    const assistantRow = {
      ...mockMessage,
      id: 'msg-assistant',
      role: 'ASSISTANT' as const,
      content: 'The previous answer.',
      metadata: null,
    };
    const userRow = {
      ...mockMessage,
      id: 'msg-user',
      role: 'USER' as const,
      content: 'The original question?',
    };

    it('publishes the user turn an assistant answer belongs to', async () => {
      messagesRepo.findById.mockResolvedValue(assistantRow);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.findRecentByThreadId.mockResolvedValue([assistantRow, userRow]);

      await service.regenerateMessage('msg-assistant', 'user-1');

      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({ messageId: 'msg-user', content: 'The original question?' }),
      );
    });

    it('prefers the recorded source message over a positional guess', async () => {
      messagesRepo.findById.mockImplementation((id: string) =>
        Promise.resolve(
          id === 'msg-assistant'
            ? { ...assistantRow, metadata: { sourceMessageId: 'msg-source' } }
            : { ...userRow, id: 'msg-source', content: 'Recorded question?' },
        ),
      );
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await service.regenerateMessage('msg-assistant', 'user-1');

      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({ messageId: 'msg-source', content: 'Recorded question?' }),
      );
    });

    it('regenerates a user row as itself', async () => {
      messagesRepo.findById.mockResolvedValue(userRow);
      threadsRepo.findById!.mockResolvedValue(mockThread);

      await service.regenerateMessage('msg-user', 'user-1');

      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.objectContaining({ messageId: 'msg-user' }),
      );
    });

    it('refuses when there is no question to re-run, instead of publishing a dead id', async () => {
      messagesRepo.findById.mockResolvedValue(assistantRow);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.findRecentByThreadId.mockResolvedValue([assistantRow]);

      await expect(service.regenerateMessage('msg-assistant', 'user-1')).rejects.toThrow(
        BusinessException,
      );
      expect(rabbitMQ.publish).not.toHaveBeenCalled();
    });
  });

  describe('handleMessageRouted failure reporting', () => {
    it('reports a failure raised before the model call instead of going silent', async () => {
      // resolveRoutedMessageWindow throws when the routed id is not a user row
      // in the window. That throw used to happen outside the try, so no error
      // row was written and no terminal frame was emitted: the client waited
      // for an answer that was never coming.
      messagesRepo.findRecentByThreadId.mockResolvedValue([]);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.create.mockResolvedValue({ ...mockMessage, role: 'ASSISTANT' as const });

      await expect(
        service.handleMessageRouted({
          messageId: 'missing',
          threadId: 'thread-1',
          selectedProvider: 'GEMINI',
          selectedModel: 'gemini-2.5-flash',
          routingMode: 'AUTO',
          timestamp: new Date().toISOString(),
        }),
      ).rejects.toThrow();

      expect(streamService.emitError).toHaveBeenCalled();
    });

    it('stores a privacy-first refusal as it is, before any model, helper or override', async () => {
      const attachmentInfo = { mimeTypes: vi.fn(), textOnly: vi.fn() };
      const contextSaveOrchestrator = { handle: vi.fn() };
      Object.assign(service, { attachmentInfo, contextSaveOrchestrator });
      messagesRepo.findRecentByThreadId.mockResolvedValue([
        { ...mockMessage, content: 'remove the background', metadata: { fileIds: ['file-1'] } },
      ]);
      threadsRepo.findById!.mockResolvedValue({ ...mockThread, routingMode: 'PRIVACY_FIRST' });
      messagesRepo.create.mockResolvedValue({ ...mockMessage, role: 'ASSISTANT' as const });

      await expect(
        service.handleMessageRouted({
          messageId: 'msg-1',
          threadId: 'thread-1',
          selectedProvider: 'UNAVAILABLE',
          selectedModel: 'NONE',
          routingMode: 'PRIVACY_FIRST',
          routingRefusalCode: 'PRIVACY_FIRST_NO_LOCAL_MODEL',
          timestamp: new Date().toISOString(),
        }),
      ).rejects.toMatchObject({ code: 'PRIVACY_FIRST_NO_LOCAL_MODEL' });

      expect(streamService.emitError).toHaveBeenCalledWith(
        'thread-1',
        expect.stringContaining('Privacy-first mode only uses models on this server'),
        {
          code: 'PRIVACY_FIRST_NO_LOCAL_MODEL',
          messageKey: 'chat.errors.privacyFirstNoLocalModel',
        },
      );
      expect(contextSaveOrchestrator.handle).not.toHaveBeenCalled();
      expect(contextAssembly.assemble).not.toHaveBeenCalled();
      expect(attachmentInfo.mimeTypes).not.toHaveBeenCalled();
      expect(executionManager.execute).not.toHaveBeenCalled();
    });
  });

  // pack §10/§88: an attached-image EDIT the router left on a chat model goes
  // to the first edit-capable image provider; a question or a PDF stays chat.
  // 2026-11-29 privacy: the answer, the judge and every helper of a turn run inside this scope.
  describe('local-only turns', () => {
    const answered = {
      content: 'ok',
      provider: 'local-ollama',
      model: 'gemma3:4b',
      latencyMs: 5,
      usedFallback: false,
    };
    const seenByExecution = async (threadMode: string, routingMode: string): Promise<unknown> => {
      let seen: unknown = 'not run';
      messagesRepo.findRecentByThreadId.mockResolvedValue([{ ...mockMessage, content: 'hello' }]);
      threadsRepo.findById!.mockResolvedValue({ ...mockThread, routingMode: threadMode });
      executionManager.execute!.mockImplementation(async () => {
        seen = currentLocalOnlyTurn();
        return answered;
      });
      messagesRepo.create.mockResolvedValue({ ...mockMessage, role: 'ASSISTANT' as const });
      await service.handleMessageRouted({
        messageId: 'msg-1',
        threadId: 'thread-1',
        selectedProvider: 'local-ollama',
        selectedModel: 'gemma3:4b',
        routingMode,
        timestamp: new Date().toISOString(),
      });
      return seen;
    };

    it.each([
      ['AUTO', 'LOCAL_ONLY'],
      ['AUTO', 'PRIVACY_FIRST'],
      ['LOCAL_ONLY', 'MANUAL_MODEL'],
      ['PRIVACY_FIRST', 'AUTO'],
    ])('thread %s, message %s: the answer runs as a local-only turn', async (thread, message) => {
      expect(await seenByExecution(thread, message)).toBeDefined();
    });

    it('an ordinary turn runs without the scope', async () => {
      expect(await seenByExecution('AUTO', 'AUTO')).toBeUndefined();
    });

    it('research done at send time on a local-only thread is part of the same scope', async () => {
      let seen: unknown = 'not run';
      vi.spyOn(service, 'runResearchForIntent').mockImplementation(async () => {
        seen = currentLocalOnlyTurn();
        return null;
      });
      threadsRepo.findById!.mockResolvedValue({ ...mockThread, routingMode: 'LOCAL_ONLY' });

      await service.createMessage(
        'user-1',
        { threadId: 'thread-1', content: 'find my symptoms', researchMode: ResearchMode.AUTO },
        'token',
      );
      await vi.waitFor(() => expect(rabbitMQ.publish).toHaveBeenCalled());

      expect(seen).toBeDefined();
    });
  });

  describe('handleMessageRouted — attached-image edit intent', () => {
    const route = async (
      content: string,
      mimeTypes: string[],
      routingMode = 'AUTO',
    ): Promise<unknown> => {
      const attachmentInfo = { mimeTypes: vi.fn().mockResolvedValue(mimeTypes), textOnly: vi.fn() };
      Object.assign(service, { attachmentInfo });
      messagesRepo.findRecentByThreadId.mockResolvedValue([
        { ...mockMessage, content, metadata: { fileIds: ['file-1'] } },
      ]);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      executionManager.execute!.mockResolvedValue({
        content: 'ok',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        latencyMs: 5,
        usedFallback: false,
      });
      messagesRepo.create.mockResolvedValue({ ...mockMessage, role: 'ASSISTANT' as const });
      await service.handleMessageRouted({
        messageId: 'msg-1',
        threadId: 'thread-1',
        selectedProvider: 'GEMINI',
        selectedModel: 'gemini-2.5-flash',
        routingMode,
        timestamp: new Date().toISOString(),
      });
      return executionManager.execute!.mock.calls[0]?.[0];
    };

    it.each(['LOCAL_ONLY', 'PRIVACY_FIRST'])(
      'never sends the picture to a cloud image editor on a %s message',
      async (mode) => {
        expect(await route('remove the background', ['image/png'], mode)).toMatchObject({
          selectedProvider: 'GEMINI',
        });
      },
    );

    it.each([
      ['remove the background', ['image/png'], 'IMAGE_GEMINI'],
      ['احذف الخلفية', ['image/jpeg'], 'IMAGE_GEMINI'],
      ['what is this?', ['image/png'], 'GEMINI'],
      ['make this shorter', ['application/pdf'], 'GEMINI'],
    ])('"%s" with %j → %s', async (content, mimeTypes, expected) => {
      expect(await route(content, mimeTypes)).toMatchObject({ selectedProvider: expected });
    });
  });

  describe('handleMessageRouted — "save this as memory" (owner feature 11)', () => {
    const payload = {
      messageId: 'msg-1',
      threadId: 'thread-1',
      selectedProvider: 'GEMINI',
      selectedModel: 'gemini-2.5-flash',
      routingMode: 'AUTO',
      timestamp: new Date().toISOString(),
    };

    beforeEach(() => {
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.create.mockImplementation(async (data: { content: string }) => ({
        ...mockMessage,
        id: 'assistant-1',
        role: 'ASSISTANT' as const,
        content: data.content,
      }));
    });

    it('saves, stores the localized confirmation and never calls a model', async () => {
      const trySave = vi.fn().mockResolvedValue({
        kind: 'MEMORY',
        memoryId: 'mem-1',
        memoryType: 'FACT',
        size: 42,
        preview: 'أعمل في مايونكير',
        created: true,
      });
      Object.assign(service, { saveToContext: { trySave } });
      messagesRepo.findRecentByThreadId.mockResolvedValue([
        { ...mockMessage, content: 'احفظ هذا في الذاكرة: أعمل في مايونكير' },
      ]);

      await service.handleMessageRouted(payload);

      expect(trySave).toHaveBeenCalledWith(mockThread.userId, 'thread-1', expect.any(Array));
      expect(executionManager.execute).not.toHaveBeenCalled();
      expect(contextAssembly.assemble).not.toHaveBeenCalled();
      const stored = messagesRepo.create.mock.calls[0]?.[0] as {
        role: string;
        content: string;
        inputTokens: number;
      };
      expect(stored.role).toBe('ASSISTANT');
      expect(stored.content).toContain('تم الحفظ في ذاكرتك');
      expect(stored.content).toContain('(/memory)');
      expect(stored.inputTokens).toBe(0);
      expect(streamService.emitCompletion).toHaveBeenCalledWith(
        'thread-1',
        'CLAW',
        'save-to-context',
      );
    });

    it('runs the normal model path when the message is not a save command', async () => {
      Object.assign(service, { saveToContext: { trySave: vi.fn().mockResolvedValue(null) } });
      messagesRepo.findRecentByThreadId.mockResolvedValue([
        { ...mockMessage, content: 'What do you remember about me?' },
      ]);
      executionManager.execute!.mockResolvedValue({
        content: 'ok',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        latencyMs: 5,
        usedFallback: false,
      });

      await service.handleMessageRouted(payload);

      expect(executionManager.execute).toHaveBeenCalledTimes(1);
    });

    it('on an AI save turn, tells the model what was saved and stores the card record (ADR-134)', async () => {
      const record = {
        status: 'SAVED',
        memory: {
          id: 'mem-1',
          type: 'FACT',
          preview: 'Works nights.',
          link: '/memory?memoryId=mem-1',
        },
      };
      Object.assign(service, {
        contextSaveOrchestrator: {
          handle: vi
            .fn()
            .mockResolvedValue({ kind: 'AI', record, modelNote: 'PLATFORM ACTION saved' }),
        },
      });
      messagesRepo.findRecentByThreadId.mockResolvedValue([
        { ...mockMessage, content: 'Remember that I work nights' },
      ]);
      executionManager.execute!.mockResolvedValue({
        content: 'Done — saved to your memory.',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        latencyMs: 5,
        usedFallback: false,
      });

      await service.handleMessageRouted(payload);

      const [, context] = executionManager.execute!.mock.calls[0] ?? [];
      expect((context as { systemPrompt: string }).systemPrompt).toContain('PLATFORM ACTION saved');
      const stored = messagesRepo.create.mock.calls.at(-1)?.[0] as {
        metadata: Record<string, unknown>;
      };
      expect(stored.metadata['contextSave']).toEqual(record);
    });

    it('does not hand a save turn to memory extraction again (no duplicate suggestion)', async () => {
      Object.assign(service, {
        contextSaveOrchestrator: {
          handle: vi.fn().mockResolvedValue({
            kind: 'AI',
            record: { status: 'SAVED' },
            modelNote: 'PLATFORM ACTION saved',
          }),
        },
      });
      messagesRepo.findRecentByThreadId.mockResolvedValue([
        { ...mockMessage, content: 'Remember that I work nights' },
      ]);
      messagesRepo.create.mockImplementation(async (data: Record<string, unknown>) => ({
        ...mockMessage,
        id: 'a-1',
        role: 'ASSISTANT',
        metadata: data['metadata'],
      }));
      executionManager.execute!.mockResolvedValue({
        content: 'Saved.',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        latencyMs: 5,
        usedFallback: false,
      });

      await service.handleMessageRouted(payload);

      const [, completed] =
        (vi.mocked(rabbitMQ.publish)?.mock.calls ?? []).find(
          ([pattern]) => pattern === EventPattern.MESSAGE_COMPLETED,
        ) ?? [];
      expect(completed).toMatchObject({ userContent: undefined });
    });

    it('keeps the one answer when the agent records cannot be read, and says no origin', async () => {
      Object.assign(service, { saveToContext: { trySave: vi.fn().mockResolvedValue(null) } });
      messagesRepo.findRecentByThreadId.mockResolvedValue([mockMessage]);
      messagesRepo.findToolRowsByThreadId.mockRejectedValueOnce(new Error('database away'));
      messagesRepo.create.mockResolvedValue({ ...mockMessage, id: 'a-1', role: 'ASSISTANT' });
      executionManager.execute!.mockResolvedValue({
        content: 'Paris.',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        latencyMs: 5,
        usedFallback: false,
      });
      vi.mocked(messagesRepo.create).mockClear();
      vi.mocked(rabbitMQ.publish)?.mockClear();

      await service.handleMessageRouted(payload);

      expect(messagesRepo.create).toHaveBeenCalledTimes(1);
      const [, completed] =
        (vi.mocked(rabbitMQ.publish)?.mock.calls ?? []).find(
          ([pattern]) => pattern === EventPattern.MESSAGE_COMPLETED,
        ) ?? [];
      expect(completed).toMatchObject({ messageId: expect.any(String) });
      expect(completed).not.toHaveProperty('outsideText');
    });

    it('stores the sources exactly as the prompt numbered them, for inline [n] links', async () => {
      Object.assign(service, { saveToContext: { trySave: vi.fn().mockResolvedValue(null) } });
      messagesRepo.findRecentByThreadId.mockResolvedValue([
        { ...mockMessage, content: 'What changed in the Paris metro this year?' },
      ]);
      contextAssembly.assemble!.mockResolvedValueOnce({
        systemPrompt: null,
        threadMessages: [],
        memories: [],
        contextPackItems: [],
        fileContents: [],
        workspaceCitations: [],
        tokenBudget: 4096,
        researchEvidence: [
          {
            id: 'e1',
            title: 'RATP news',
            url: 'https://ratp.example/news',
            snippet: 'Line 14',
            source: 'web',
            providerKind: null,
            publishedAt: null,
            confidence: 0.9,
          },
        ],
      });
      executionManager.execute!.mockResolvedValue({
        content: 'Line 14 was extended [1].',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        latencyMs: 5,
        usedFallback: false,
      });

      await service.handleMessageRouted(payload);

      const stored = messagesRepo.create.mock.calls.at(-1)?.[0] as {
        metadata: Record<string, unknown>;
      };
      expect(stored.metadata['citations']).toEqual([
        { index: 1, title: 'RATP news', url: 'https://ratp.example/news', snippet: 'Line 14' },
      ]);
    });

    it('stores no citations when SEARCH_FIRST added its own numbered list to the prompt', async () => {
      Object.assign(service, { saveToContext: { trySave: vi.fn().mockResolvedValue(null) } });
      messagesRepo.findRecentByThreadId.mockResolvedValue([
        { ...mockMessage, content: 'What changed in the Paris metro this year?' },
      ]);
      contextAssembly.assemble!.mockResolvedValueOnce({
        systemPrompt: null,
        threadMessages: [],
        memories: [],
        contextPackItems: [],
        fileContents: [],
        workspaceCitations: [],
        tokenBudget: 4096,
        researchEvidence: [
          {
            id: 'e1',
            title: 'RATP news',
            url: 'https://ratp.example/news',
            snippet: 'Line 14',
            source: 'web',
            providerKind: null,
            publishedAt: null,
            confidence: 0.9,
          },
        ],
      });
      executionManager.execute!.mockResolvedValue({
        content: 'Line 14 was extended [1].',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        latencyMs: 5,
        usedFallback: false,
        searchFirst: { applied: true, resultCount: 3, runId: 'r1', warning: null },
      });

      await service.handleMessageRouted(payload);

      const stored = messagesRepo.create.mock.calls.at(-1)?.[0] as {
        metadata: Record<string, unknown>;
      };
      expect(stored.metadata).not.toHaveProperty('citations');
    });
  });

  describe('handleMessageRouted — image-output model redirect', () => {
    it.each([
      ['GEMINI', 'models/gemini-3-pro-image', 'IMAGE_GEMINI'],
      ['GROK', 'grok-imagine-image', 'IMAGE_GROK'],
      ['OPENAI', 'chatgpt-image-latest', 'IMAGE_OPENAI'],
    ])(
      'redirects %s/%s to %s instead of dispatching a chat completion',
      async (selectedProvider, selectedModel, expectedProvider) => {
        const routedPayload = {
          messageId: 'msg-1',
          threadId: 'thread-1',
          selectedProvider,
          selectedModel,
          routingMode: 'MANUAL_MODEL',
          timestamp: new Date().toISOString(),
        };
        messagesRepo.findRecentByThreadId.mockResolvedValue([mockMessage]);
        threadsRepo.findById!.mockResolvedValue(mockThread);
        executionManager.execute!.mockResolvedValue({
          content: 'Generating image…',
          provider: expectedProvider,
          model: selectedModel,
          latencyMs: 500,
          usedFallback: false,
          imageGenerationId: 'gen-1',
        });
        messagesRepo.create.mockResolvedValue({
          ...mockMessage,
          role: 'ASSISTANT' as const,
          content: 'Generating image…',
        });

        await service.handleMessageRouted(routedPayload);

        expect(executionManager.execute).toHaveBeenCalledWith(
          expect.objectContaining({ selectedProvider: expectedProvider, selectedModel }),
          expect.anything(),
          expect.anything(),
          undefined,
        );
      },
    );

    it('leaves an ordinary chat model on its connector provider', async () => {
      const routedPayload = {
        messageId: 'msg-1',
        threadId: 'thread-1',
        selectedProvider: 'GROK',
        selectedModel: 'grok-4.5',
        routingMode: 'MANUAL_MODEL',
        timestamp: new Date().toISOString(),
      };
      messagesRepo.findRecentByThreadId.mockResolvedValue([mockMessage]);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      executionManager.execute!.mockResolvedValue({
        content: 'Hi',
        provider: 'GROK',
        model: 'grok-4.5',
        latencyMs: 500,
        usedFallback: false,
      });
      messagesRepo.create.mockResolvedValue({
        ...mockMessage,
        role: 'ASSISTANT' as const,
        content: 'Hi',
      });

      await service.handleMessageRouted(routedPayload);

      expect(executionManager.execute).toHaveBeenCalledWith(
        expect.objectContaining({ selectedProvider: 'GROK', selectedModel: 'grok-4.5' }),
        expect.anything(),
        expect.anything(),
        undefined,
      );
    });
  });

  describe('handleMessageRouted', () => {
    // A second send while the first answer is running (browser QA B1-B4, 2026-12-31).
    describe('the end frame and narration of a turn', () => {
      const routed = {
        messageId: 'msg-1',
        threadId: 'thread-1',
        selectedProvider: 'GEMINI',
        selectedModel: 'gemini-2.5-flash',
        routingMode: 'MANUAL_MODEL',
        timestamp: new Date().toISOString(),
      };
      const second = { ...mockMessage, id: 'msg-2' };
      const answerTo = (sourceMessageId: string) => ({
        ...mockMessage,
        id: `answer-${sourceMessageId}`,
        role: 'ASSISTANT' as const,
        metadata: { sourceMessageId },
      });
      const run = async (rowsAtTheEnd: unknown[]): Promise<void> => {
        messagesRepo.findRecentByThreadId
          .mockResolvedValueOnce([mockMessage])
          .mockResolvedValue(rowsAtTheEnd);
        threadsRepo.findById!.mockResolvedValue(mockThread);
        executionManager.execute!.mockResolvedValue({
          content: 'ok',
          provider: 'GEMINI',
          model: 'gemini-2.5-flash',
          inputTokens: 1,
          outputTokens: 1,
          latencyMs: 1,
          usedFallback: false,
        });
        messagesRepo.create.mockResolvedValue(answerTo('msg-1'));
        await service.handleMessageRouted(routed);
      };

      it('sends no end frame for an answer a newer unanswered message replaced', async () => {
        await run([answerTo('msg-1'), second, mockMessage]);
        expect(streamService.emitCompletion).not.toHaveBeenCalled();
      });

      it.each([
        ['nothing newer was sent', [mockMessage]],
        ['the newer message is already answered', [answerTo('msg-2'), second, mockMessage]],
      ])('sends the end frame when %s', async (_name, rows) => {
        await run(rows);
        expect(streamService.emitCompletion).toHaveBeenCalledTimes(1);
      });

      it('says "back to the model" only after earlier steps of the same turn', async () => {
        const narration = (service as unknown as { narration: Record<string, Mock> }).narration;
        await run([mockMessage]);
        expect(narration.append).not.toHaveBeenCalled();
        narration.read!.mockResolvedValue([{ id: 'n1' }]);
        await run([mockMessage]);
        expect(narration.append).toHaveBeenCalledTimes(1);
      });
    });

    it('preserves localizable business error metadata on the stored assistant response', async () => {
      const routedPayload = {
        messageId: 'msg-1',
        threadId: 'thread-1',
        selectedProvider: 'GEMINI',
        selectedModel: 'gemini-2.5-flash',
        routingMode: 'MANUAL_MODEL',
        timestamp: new Date().toISOString(),
      };
      const localizableError = new BusinessException(
        'The selected model cannot process video attachments',
        'VIDEO_ATTACHMENT_PROVIDER_UNSUPPORTED',
        undefined,
        'chat.errors.videoAttachmentProviderUnsupported',
      );
      messagesRepo.findRecentByThreadId.mockResolvedValue([mockMessage]);
      threadsRepo.findById!.mockResolvedValue({
        ...mockThread,
        judgeEnabled: true,
        criticEnabled: true,
        criticModel: 'ANTHROPIC:claude-sonnet-4',
      });
      executionManager.execute!.mockRejectedValue(localizableError);
      messagesRepo.create.mockResolvedValue({
        ...mockMessage,
        role: 'ASSISTANT',
        content: localizableError.message,
      });

      await expect(service.handleMessageRouted(routedPayload)).rejects.toBe(localizableError);

      expect(executionManager.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          judgeEnabled: true,
          criticEnabled: true,
          criticModel: 'ANTHROPIC:claude-sonnet-4',
        }),
        expect.anything(),
        expect.objectContaining({
          criticEnabled: true,
          criticModel: 'ANTHROPIC:claude-sonnet-4',
        }),
        undefined,
      );

      expect(messagesRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: {
            error: true,
            sourceMessageId: 'msg-1',
            errorCode: 'VIDEO_ATTACHMENT_PROVIDER_UNSUPPORTED',
            errorMessageKey: 'chat.errors.videoAttachmentProviderUnsupported',
          },
        }),
      );
      expect(streamService.emitError).toHaveBeenCalledWith(
        'thread-1',
        'The selected model cannot process video attachments',
        {
          code: 'VIDEO_ATTACHMENT_PROVIDER_UNSUPPORTED',
          messageKey: 'chat.errors.videoAttachmentProviderUnsupported',
        },
      );
    });

    // Rich answers stage 6: the block is read only when the setting is on and the turn was offered it.
    it.each([
      ['on', true],
      ['off', false],
    ])('stores a question block as structured data with the setting %s', async (_name, enabled) => {
      const written =
        'First:\n\n```claw-questions\n{"questions":[{"question":"Which?","options":["A","B"]}]}\n```';
      (service as unknown as { tunables: unknown }).tunables = {
        get: (definition: { key: string; default: unknown }) =>
          definition.key === 'chat.questionsEnabled' ? enabled : definition.default,
      };
      messagesRepo.findRecentByThreadId.mockResolvedValue([mockMessage]);
      threadsRepo.findById!.mockResolvedValue({ ...mockThread, origin: 'WEB' });
      executionManager.execute!.mockResolvedValue({
        content: written,
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        inputTokens: 1,
        outputTokens: 1,
        latencyMs: 1,
        usedFallback: false,
      });
      messagesRepo.create.mockResolvedValue({ ...mockMessage, role: 'ASSISTANT' });

      await service.handleMessageRouted({
        messageId: 'msg-1',
        threadId: 'thread-1',
        selectedProvider: 'GEMINI',
        selectedModel: 'gemini-2.5-flash',
        routingMode: 'MANUAL_MODEL',
        timestamp: new Date().toISOString(),
      });

      const stored = messagesRepo.create.mock.calls.at(-1)?.[0] as {
        content: string;
        metadata?: { blocks?: unknown };
      };
      expect(stored.content).toBe(enabled ? 'First:\n\n1. Which?\n   - A) A\n   - B) B' : written);
      expect(stored.metadata?.blocks === undefined).toBe(!enabled);
      expect(executionManager.execute!.mock.calls[0]?.[1]).toEqual(
        enabled
          ? expect.objectContaining({ questionsOffered: expect.anything() })
          : expect.not.objectContaining({ questionsOffered: expect.anything() }),
      );
    });

    it('passes crawlRetrieval pages to execute() when the routed message ran a SITE_CRAWL', async () => {
      const routedPayload = {
        messageId: 'msg-1',
        threadId: 'thread-1',
        selectedProvider: 'GEMINI',
        selectedModel: 'gemini-2.5-flash',
        routingMode: 'MANUAL_MODEL',
        timestamp: new Date().toISOString(),
      };
      const crawlMessage = {
        ...mockMessage,
        metadata: {
          research: {
            runId: 'run-1',
            mode: 'SITE_CRAWL',
            bundle: {
              items: [
                { url: 'https://example.com/', title: 'Home', snippet: 'Homepage text' },
                { url: 'https://example.com/about', title: 'About', snippet: 'About text' },
              ],
            },
          },
        },
      };
      messagesRepo.findRecentByThreadId.mockResolvedValue([crawlMessage]);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      executionManager.execute!.mockResolvedValue({
        content: 'Audit done.',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        latencyMs: 900,
        usedFallback: false,
      });
      messagesRepo.create.mockResolvedValue({
        ...mockMessage,
        role: 'ASSISTANT' as const,
        content: 'Audit done.',
      });

      await service.handleMessageRouted(routedPayload);

      expect(executionManager.execute).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.anything(),
        {
          pages: [
            { url: 'https://example.com/', title: 'Home', content: 'Homepage text' },
            { url: 'https://example.com/about', title: 'About', content: 'About text' },
          ],
        },
      );
    });

    it('does not pass crawlRetrieval for a SEARCH_ONLY run — nothing further is worth asking for', async () => {
      const routedPayload = {
        messageId: 'msg-1',
        threadId: 'thread-1',
        selectedProvider: 'GEMINI',
        selectedModel: 'gemini-2.5-flash',
        routingMode: 'MANUAL_MODEL',
        timestamp: new Date().toISOString(),
      };
      const searchMessage = {
        ...mockMessage,
        metadata: {
          research: {
            runId: 'run-2',
            mode: 'SEARCH_ONLY',
            bundle: { items: [{ url: 'https://example.com/', title: 'Home', snippet: 'x' }] },
          },
        },
      };
      messagesRepo.findRecentByThreadId.mockResolvedValue([searchMessage]);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      executionManager.execute!.mockResolvedValue({
        content: 'Answer.',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        latencyMs: 900,
        usedFallback: false,
      });
      messagesRepo.create.mockResolvedValue({
        ...mockMessage,
        role: 'ASSISTANT' as const,
        content: 'Answer.',
      });

      await service.handleMessageRouted(routedPayload);

      expect(executionManager.execute).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.anything(),
        undefined,
      );
    });

    it('assembles context and attachments from the routed user message, excluding newer turns', async () => {
      const olderAssistant = {
        ...mockMessage,
        id: 'msg-assistant-old',
        role: 'ASSISTANT' as const,
        content: 'Earlier answer',
      };
      const routedUserMessage = {
        ...mockMessage,
        id: 'msg-routed',
        content: 'Describe old-video.mp4',
        metadata: { fileIds: ['file-old'] },
      };
      const newerUserMessage = {
        ...mockMessage,
        id: 'msg-newer',
        content: 'Describe new-video.mp4',
        metadata: { fileIds: ['file-new'] },
      };
      const errorAssistant = {
        ...mockMessage,
        id: 'msg-error',
        role: 'ASSISTANT' as const,
        content: 'Provider failed',
      };
      const routedPayload = {
        messageId: 'msg-routed',
        threadId: 'thread-1',
        selectedProvider: 'GEMINI',
        selectedModel: 'gemini-2.5-flash',
        routingMode: 'AUTO',
        timestamp: new Date().toISOString(),
      };

      messagesRepo.findRecentByThreadId.mockResolvedValue([
        newerUserMessage,
        routedUserMessage,
        olderAssistant,
      ]);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      executionManager.execute!.mockRejectedValue(new Error('Provider failed'));
      messagesRepo.create.mockResolvedValue(errorAssistant);

      await expect(service.handleMessageRouted(routedPayload)).rejects.toThrow('Provider failed');

      expect(contextAssembly.assemble).toHaveBeenCalledWith(
        'user-1',
        [olderAssistant, routedUserMessage],
        expect.any(Object),
        undefined,
        ['file-old'],
        undefined,
        'AUTO',
      );
    });

    it('fails closed when the routed message is absent from the recent thread window', async () => {
      messagesRepo.findRecentByThreadId.mockResolvedValue([
        { ...mockMessage, id: 'msg-different' },
      ]);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      // The failure now reaches the reporting path, which writes an error row.
      // It used to throw before the guarded region and write nothing at all,
      // which is what left the client waiting on an answer that never came.
      messagesRepo.create.mockResolvedValue({
        ...mockMessage,
        id: 'msg-error',
        role: 'ASSISTANT' as const,
      });

      await expect(
        service.handleMessageRouted({
          messageId: 'msg-missing',
          threadId: 'thread-1',
          selectedProvider: 'GEMINI',
          selectedModel: 'gemini-2.5-flash',
          routingMode: 'AUTO',
          timestamp: new Date().toISOString(),
        }),
      ).rejects.toMatchObject({ code: 'ROUTED_MESSAGE_NOT_FOUND' });

      expect(contextAssembly.assemble).not.toHaveBeenCalled();
      expect(executionManager.execute).not.toHaveBeenCalled();
      // Fails closed LOUDLY: an error row and a terminal frame, so the client
      // stops waiting instead of spinning until its own timeout.
      expect(streamService.emitError).toHaveBeenCalled();
    });

    it('publishes message.completed even when execution fails after storing an error response', async () => {
      const routedPayload = {
        messageId: 'msg-1',
        threadId: 'thread-1',
        selectedProvider: 'FILE_GENERATION',
        selectedModel: 'auto',
        routingMode: 'AUTO',
        timestamp: new Date().toISOString(),
      };
      const errorAssistant = {
        ...mockMessage,
        id: 'msg-error-1',
        role: 'ASSISTANT' as const,
        content: '⚠️ Cloud provider GEMINI returned status 429',
        provider: 'FILE_GENERATION',
        model: 'auto',
        routingMode: 'AUTO' as const,
        usedFallback: true,
        metadata: { error: true, sourceMessageId: 'msg-1' },
      };

      messagesRepo.findRecentByThreadId.mockResolvedValue([mockMessage]);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      executionManager.execute!.mockRejectedValue(
        new Error('Cloud provider GEMINI returned status 429'),
      );
      messagesRepo.create.mockResolvedValue(errorAssistant);

      await expect(service.handleMessageRouted(routedPayload)).rejects.toThrow(
        'Cloud provider GEMINI returned status 429',
      );

      expect(messagesRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          threadId: 'thread-1',
          role: 'ASSISTANT',
          provider: 'FILE_GENERATION',
          model: 'auto',
          usedFallback: true,
          metadata: { error: true, sourceMessageId: 'msg-1' },
        }),
      );
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_COMPLETED,
        expect.objectContaining({
          messageId: 'msg-1',
          threadId: 'thread-1',
          assistantMessageId: 'msg-error-1',
          provider: 'FILE_GENERATION',
          model: 'auto',
          usedFallback: true,
          content: '⚠️ Cloud provider GEMINI returned status 429',
        }),
      );
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_COMPLETED,
        expect.objectContaining({
          executionSuccess: false,
          finalStatus: 'failed',
          errorMessage: 'Cloud provider GEMINI returned status 429',
        }),
      );
    });

    it('tells memory-service when the chat has memory off, so nothing is learned from it (SEC-006)', async () => {
      messagesRepo.findRecentByThreadId.mockResolvedValue([mockMessage]);
      threadsRepo.findById!.mockResolvedValue({ ...mockThread, useMemory: false });
      executionManager.execute!.mockRejectedValue(new Error('boom'));
      messagesRepo.create.mockResolvedValue({
        ...mockMessage,
        id: 'msg-error-2',
        role: 'ASSISTANT',
      });

      await expect(
        service.handleMessageRouted({
          messageId: 'msg-1',
          threadId: 'thread-1',
          selectedProvider: 'GEMINI',
          selectedModel: 'gemini-2.5-flash',
          routingMode: 'AUTO',
          timestamp: new Date().toISOString(),
        }),
      ).rejects.toThrow('boom');

      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_COMPLETED,
        expect.objectContaining({ useMemory: false }),
      );
    });

    // Live UAT (2026-08-16) — the routing decision's confidence/costClass
    // were computed by routing-service but never reached the stored
    // message's routeRoadmap, so the frontend's "Why this model?" panel
    // silently rendered them as "-"/"Unknown" for every AUTO message.
    it('carries confidence and costClass from the routed payload into the stored routeRoadmap', async () => {
      const routedPayload = {
        messageId: 'msg-1',
        threadId: 'thread-1',
        selectedProvider: 'GEMINI',
        selectedModel: 'gemini-2.5-flash',
        routingMode: 'AUTO',
        confidence: 0.92,
        costClass: 'medium',
        timestamp: new Date().toISOString(),
      };
      const assistantMessage = {
        ...mockMessage,
        id: 'msg-assistant-1',
        role: 'ASSISTANT' as const,
        content: 'Hi there!',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
      };

      messagesRepo.findRecentByThreadId.mockResolvedValue([mockMessage]);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      executionManager.execute!.mockResolvedValue({
        content: 'Hi there!',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        latencyMs: 1200,
        usedFallback: false,
      });
      messagesRepo.create.mockResolvedValue(assistantMessage);

      await service.handleMessageRouted(routedPayload);

      expect(messagesRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({
            routeRoadmap: expect.objectContaining({
              confidence: 0.92,
              costClass: 'medium',
            }),
          }),
        }),
      );
    });

    // A thread's title was whatever the list truncated the first prompt to,
    // cut mid-word and mid-markdown. It is now derived from the opening
    // sentence — and derived rather than model-written, because every call in
    // this service runs through the token-deduction chokepoint and a title is
    // not something the user asked to spend their allowance on.
    describe('thread auto-titling', () => {
      const routedPayload = {
        messageId: 'msg-1',
        threadId: 'thread-1',
        selectedProvider: 'GEMINI',
        selectedModel: 'gemini-2.5-flash',
        routingMode: 'AUTO',
        timestamp: new Date().toISOString(),
      };

      function arrangeAnswer(): void {
        messagesRepo.findRecentByThreadId.mockResolvedValue([mockMessage]);
        executionManager.execute!.mockResolvedValue({
          content: 'Hi there!',
          provider: 'GEMINI',
          model: 'gemini-2.5-flash',
          latencyMs: 1200,
          usedFallback: false,
        });
        messagesRepo.create.mockResolvedValue({
          ...mockMessage,
          id: 'msg-assistant-1',
          role: 'ASSISTANT' as const,
        });
      }

      it('names an unnamed thread after its opening sentence', async () => {
        arrangeAnswer();
        threadsRepo.findById!.mockResolvedValue({ ...mockThread, title: null });
        messagesRepo.findAllByThreadIdAscending.mockResolvedValue([
          { ...mockMessage, role: 'USER' as const, content: 'Explain partial indexes. Be brief.' },
        ]);

        await service.handleMessageRouted(routedPayload);

        expect(threadsRepo.update).toHaveBeenCalledWith(
          'thread-1',
          expect.objectContaining({ title: 'Explain partial indexes' }),
        );
      });

      it('never renames a thread that already has a title', async () => {
        // A thread that renamed itself as the conversation moved on would be
        // unfindable in the list, and would silently discard a name the person
        // typed themselves.
        arrangeAnswer();
        threadsRepo.findById!.mockResolvedValue({ ...mockThread, title: 'Chosen by hand' });

        await service.handleMessageRouted(routedPayload);

        expect(messagesRepo.findAllByThreadIdAscending).not.toHaveBeenCalled();
        expect(threadsRepo.update).toHaveBeenCalledWith(
          'thread-1',
          expect.not.objectContaining({ title: expect.anything() }),
        );
      });

      it('treats a blank title as unnamed', async () => {
        arrangeAnswer();
        threadsRepo.findById!.mockResolvedValue({ ...mockThread, title: '   ' });
        messagesRepo.findAllByThreadIdAscending.mockResolvedValue([
          { ...mockMessage, role: 'USER' as const, content: 'Fix the build' },
        ]);

        await service.handleMessageRouted(routedPayload);

        expect(threadsRepo.update).toHaveBeenCalledWith(
          'thread-1',
          expect.objectContaining({ title: 'Fix the build' }),
        );
      });

      it('skips past a system or tool row to find the opening turn', async () => {
        arrangeAnswer();
        threadsRepo.findById!.mockResolvedValue({ ...mockThread, title: null });
        messagesRepo.findAllByThreadIdAscending.mockResolvedValue([
          { ...mockMessage, role: 'SYSTEM' as const, content: 'You are a helpful assistant.' },
          { ...mockMessage, role: 'USER' as const, content: 'Why is the build red?' },
        ]);

        await service.handleMessageRouted(routedPayload);

        expect(threadsRepo.update).toHaveBeenCalledWith(
          'thread-1',
          expect.objectContaining({ title: 'Why is the build red?' }),
        );
      });

      it('leaves the thread unnamed when nothing usable can be derived', async () => {
        // A title of backticks is worse than no title, and the list already
        // renders an unnamed thread perfectly well.
        arrangeAnswer();
        threadsRepo.findById!.mockResolvedValue({ ...mockThread, title: null });
        messagesRepo.findAllByThreadIdAscending.mockResolvedValue([
          { ...mockMessage, role: 'USER' as const, content: '```\ncode only\n```' },
        ]);

        await service.handleMessageRouted(routedPayload);

        expect(threadsRepo.update).toHaveBeenCalledWith(
          'thread-1',
          expect.not.objectContaining({ title: expect.anything() }),
        );
      });
    });
  });

  // ADR-120: single chat records what each attachment actually was for the
  // lane that answered, in the same metadata.fileDelivery shape compare uses.
  describe('handleMessageRouted — attachment delivery provenance', () => {
    const routedPayload = {
      messageId: 'msg-1',
      threadId: 'thread-1',
      selectedProvider: 'DEEPSEEK',
      selectedModel: 'deepseek-chat',
      routingMode: 'MANUAL_MODEL',
      timestamp: new Date().toISOString(),
    };

    const arrange = (fileDelivery?: unknown[], helperExecutions?: unknown[]): void => {
      messagesRepo.findRecentByThreadId.mockResolvedValue([mockMessage]);
      threadsRepo.findById!.mockResolvedValue(mockThread);
      executionManager.execute!.mockResolvedValue({
        content: 'I cannot see the image, but its text says the total is 42.',
        provider: 'DEEPSEEK',
        model: 'deepseek-chat',
        latencyMs: 500,
        usedFallback: false,
        ...(fileDelivery === undefined ? {} : { fileDelivery }),
        ...(helperExecutions === undefined ? {} : { helperExecutions }),
      });
      messagesRepo.create.mockResolvedValue({ ...mockMessage, role: 'ASSISTANT' as const });
    };

    it('stores the lane record on the assistant message metadata', async () => {
      const fileDelivery = [
        {
          fileId: 'img-1',
          filename: 'receipt.png',
          mimeType: 'image/png',
          provider: 'DEEPSEEK',
          model: 'deepseek-chat',
          mode: 'OMITTED_NO_VISION',
          reason: 'file_delivery.reason.no_vision',
        },
      ];
      arrange(fileDelivery);

      await service.handleMessageRouted(routedPayload);

      expect(messagesRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'ASSISTANT',
          metadata: expect.objectContaining({ fileDelivery }),
        }),
      );
    });

    // ADR-120 batch 5: the helper that described the image is recorded beside
    // the delivery, and the message's provider/model stay the lane's own.
    it('records helperExecutions without replacing the message provider/model', async () => {
      const fileDelivery = [
        {
          fileId: 'img-1',
          filename: 'receipt.png',
          mimeType: 'image/png',
          provider: 'DEEPSEEK',
          model: 'deepseek-chat',
          mode: 'DERIVED_IMAGE_TEXT',
          helperProvider: 'GEMINI',
          helperModel: 'gemini-2.5-flash',
        },
      ];
      const helperExecutions = [
        {
          kind: 'VISION',
          provider: 'GEMINI',
          model: 'gemini-2.5-flash',
          fileId: 'img-1',
          latencyMs: 812,
          outcome: 'SUCCEEDED',
        },
      ];
      arrange(fileDelivery, helperExecutions);

      await service.handleMessageRouted(routedPayload);

      expect(messagesRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'ASSISTANT',
          provider: 'DEEPSEEK',
          model: 'deepseek-chat',
          metadata: expect.objectContaining({ fileDelivery, helperExecutions }),
        }),
      );
    });

    it('adds no fileDelivery key to a turn without attachments', async () => {
      arrange();

      await service.handleMessageRouted(routedPayload);

      expect(messagesRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'ASSISTANT',
          metadata: expect.not.objectContaining({ fileDelivery: expect.anything() }),
        }),
      );
    });
  });
  // ADR-271: a pasted video or post link is read before the turn is answered.
  describe('linked videos and posts', () => {
    const pageUrl = 'https://video.example.test/watch?v=1';
    const link = {
      url: pageUrl,
      origin: 'PASTED',
      title: 'Launch day',
      description: '',
      transcript: [],
      fileId: 'fetched-1',
    };
    let prepare: Mock;

    beforeEach(() => {
      prepare = vi.fn().mockResolvedValue({ links: [link], fileIds: ['fetched-1'] });
      Object.assign(service, { mediaLinks: { prepare } });
      threadsRepo.findById?.mockResolvedValue(mockThread);
      messagesRepo.findRecentByThreadId.mockResolvedValue([]);
      // The row as stored: what was sent last, until a test edits it.
      messagesRepo.findById.mockImplementation(async () => ({
        ...mockMessage,
        content: (messagesRepo.create.mock.calls.at(-1)?.[0] as { content?: string })?.content,
      }));
    });

    // The logger publishes on the same bus: only the turn events are counted.
    const turns = (): Record<string, unknown>[] =>
      (rabbitMQ.publish as Mock).mock.calls
        .filter(([pattern]) => pattern === EventPattern.MESSAGE_CREATED)
        .map(([, payload]) => payload as Record<string, unknown>);

    it('returns at once, reads the link, stores it with the download, then publishes', async () => {
      let finish: (value: unknown) => void = vi.fn();
      prepare.mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );

      await service.createMessage(
        'user-1',
        { threadId: 'thread-1', content: `what happens here ${pageUrl}`, fileIds: ['own-1'] },
        '',
      );
      await vi.waitFor(() => expect(prepare).toHaveBeenCalled());
      expect(turns()).toHaveLength(0);
      finish({ links: [link], fileIds: ['fetched-1'] });
      await vi.waitFor(() => expect(turns()).toHaveLength(1));

      expect(prepare).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', threadId: 'thread-1', searchUrls: [] }),
      );
      expect(messagesRepo.updateMetadata).toHaveBeenLastCalledWith(
        mockMessage.id,
        expect.objectContaining({ mediaLinks: [link], fileIds: ['own-1', 'fetched-1'] }),
      );
    });

    it('still publishes when reading the link throws', async () => {
      prepare.mockRejectedValue(new Error('live-service down'));

      await service.createMessage('user-1', { threadId: 'thread-1', content: pageUrl }, '');

      await vi.waitFor(() => expect(turns()).toHaveLength(1));
    });

    it('does not read links for a message without one', async () => {
      await service.createMessage('user-1', { threadId: 'thread-1', content: 'Hello' }, '');

      expect(prepare).not.toHaveBeenCalled();
      expect(turns()).toHaveLength(1);
    });

    it('writes and publishes nothing once the message was edited while its link was read', async () => {
      prepare.mockImplementation(async () => {
        messagesRepo.findById.mockResolvedValue({ ...mockMessage, content: 'something else' });
        return { links: [link], fileIds: ['fetched-1'] };
      });

      await service.createMessage('user-1', { threadId: 'thread-1', content: pageUrl }, '');
      await vi.waitFor(() => expect(prepare).toHaveBeenCalled());
      await new Promise((resolve) => {
        setImmediate(resolve);
      });

      expect(turns()).toHaveLength(0);
      expect(messagesRepo.updateMetadata).not.toHaveBeenCalled();
    });

    const edited = {
      ...mockMessage,
      role: 'USER' as const,
      content: `see ${pageUrl}`,
      originalContent: null,
      metadata: { fileIds: ['own-1', 'fetched-1'], mediaLinks: [link] },
    };

    it('drops the old link and its download when the edit removes the link', async () => {
      messagesRepo.findById.mockResolvedValue(edited);

      await service.editAndRerunMessage('msg-1', 'user-1', 'never mind');

      expect(messagesRepo.updateMetadata).toHaveBeenCalledWith('msg-1', { fileIds: ['own-1'] });
      expect(prepare).not.toHaveBeenCalled();
      expect(turns()[0]?.['content']).toBe('never mind');
    });

    it('reads the links of the edited text, reusing what was read, before the re-run', async () => {
      messagesRepo.findById
        .mockResolvedValueOnce(edited)
        .mockResolvedValue({ ...edited, content: `summarise ${pageUrl}` });

      await service.editAndRerunMessage('msg-1', 'user-1', `summarise ${pageUrl}`);
      await vi.waitFor(() => expect(turns()).toHaveLength(1));

      expect(prepare).toHaveBeenCalledWith(
        expect.objectContaining({ text: `summarise ${pageUrl}`, reusable: [link] }),
      );
      expect(prepare.mock.invocationCallOrder[0]).toBeLessThan(
        (rabbitMQ.publish as Mock).mock.invocationCallOrder.at(-1) ?? 0,
      );
    });

    const readOnly = { ...link, fileId: undefined };
    const earlierRow = (links: unknown[]) => ({
      ...mockMessage,
      id: 'earlier-1',
      role: 'USER' as const,
      metadata: { mediaLinks: links },
    });

    it('lets a follow-up without a link reach a link the thread only read', async () => {
      messagesRepo.findRecentByThreadId.mockResolvedValue([earlierRow([readOnly])]);

      await service.createMessage(
        'user-1',
        { threadId: 'thread-1', content: 'what colour was the car?' },
        '',
      );
      await vi.waitFor(() => expect(turns()).toHaveLength(1));

      expect(prepare).toHaveBeenCalledWith(
        expect.objectContaining({ known: [expect.objectContaining({ url: pageUrl })] }),
      );
      expect(messagesRepo.updateMetadata).toHaveBeenLastCalledWith(
        mockMessage.id,
        expect.objectContaining({ fileIds: ['fetched-1'] }),
      );
    });

    it('stays a plain send when everything the thread linked was already downloaded', async () => {
      messagesRepo.findRecentByThreadId.mockResolvedValue([earlierRow([link])]);

      await service.createMessage('user-1', { threadId: 'thread-1', content: 'thanks' }, '');

      expect(turns()).toHaveLength(1);
      expect(prepare).not.toHaveBeenCalled();
    });

    it('never offers a link the edit removed from the message', async () => {
      messagesRepo.findById.mockResolvedValue({ ...edited, metadata: { mediaLinks: [readOnly] } });

      await service.editAndRerunMessage('msg-1', 'user-1', 'never mind');
      await vi.waitFor(() => expect(turns()).toHaveLength(1));

      expect(prepare).not.toHaveBeenCalled();
    });
  });

  describe('Deep research branches (ADR-307)', () => {
    const REQUEST_ID = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';
    let start: { start: Mock; replayOf: Mock };
    let chat: { rewrite: Mock };
    const report = {
      ...mockMessage,
      id: 'msg-report',
      role: 'ASSISTANT' as const,
      metadata: { type: 'deep_research', deepResearch: { jobId: 'job-1', state: 'WRITTEN' } },
    };
    const turn = { ...mockMessage, id: 'msg-turn', metadata: { researchMode: 'DEEP_RESEARCH' } };

    beforeEach(() => {
      start = {
        start: vi.fn().mockResolvedValue({ ...mockMessage, id: 'msg-started' }),
        replayOf: vi.fn().mockResolvedValue(null),
      };
      chat = { rewrite: vi.fn().mockResolvedValue(undefined) };
      Object.assign(service as unknown as Record<string, unknown>, {
        deepResearchStart: start,
        deepResearchChat: chat,
      });
      threadsRepo.findById!.mockResolvedValue(mockThread);
      messagesRepo.findRecentByThreadId.mockResolvedValue([]);
    });

    it('starts the job from a Deep research pick, publishes nothing to routing and answers with the stored user message', async () => {
      const result = await service.createMessage(
        'user-1',
        {
          threadId: 'thread-1',
          content: 'How do heat pumps age?',
          researchMode: 'DEEP_RESEARCH',
          confirmedPaid: true,
          confirmedPriceMicroUsd: 1_000_000,
          clientRequestId: REQUEST_ID,
        } as never,
        '',
      );

      expect(result.id).toBe('msg-started');
      expect(start.start).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          threadId: 'thread-1',
          topic: 'How do heat pumps age?',
          confirmedPaid: true,
          confirmedPriceMicroUsd: 1_000_000,
          clientRequestId: REQUEST_ID,
        }),
      );
      expect(rabbitMQ.publish).not.toHaveBeenCalledWith(
        EventPattern.MESSAGE_CREATED,
        expect.anything(),
      );
    });

    describe('on a plan without the research unlock (Starter, Plus)', () => {
      const send = (researchMode: string): Promise<unknown> =>
        service.createMessage(
          'user-1',
          { threadId: 'thread-1', content: 'How do heat pumps age?', researchMode } as never,
          '',
        );
      let gate: { assertCanSendMessage: Mock; assertResearchAccess: Mock };

      beforeEach(() => {
        const refuse = (): never => {
          throw new BusinessException('Plan lacks research', 'PLAN_FEATURE_DISABLED', 403);
        };
        gate = (service as unknown as { accessControlService: typeof gate }).accessControlService;
        gate.assertResearchAccess.mockImplementation(async () => refuse());
        gate.assertCanSendMessage.mockImplementation(
          async (_userId: string, options: { requireFeature?: string } = {}) =>
            options.requireFeature === 'allowResearchMode' ? refuse() : null,
        );
      });

      it('starts Deep research, which auth admits and charges, with the permission still asked', async () => {
        await send('DEEP_RESEARCH');

        expect(start.start).toHaveBeenCalledTimes(1);
        expect(gate.assertCanSendMessage).toHaveBeenCalledWith(
          'user-1',
          expect.objectContaining({ requirePermission: 'RESEARCH_USE' }),
        );
      });

      it('starts nothing for a role without the research permission', async () => {
        gate.assertCanSendMessage.mockRejectedValue(
          new BusinessException('No permission', 'INSUFFICIENT_PERMISSIONS', 403),
        );

        await expect(send('DEEP_RESEARCH')).rejects.toMatchObject({
          code: 'INSUFFICIENT_PERMISSIONS',
        });
        expect(start.start).not.toHaveBeenCalled();
      });

      it('still refuses an ordinary research mode', async () => {
        await expect(send('SEARCH')).rejects.toMatchObject({ code: 'PLAN_FEATURE_DISABLED' });
      });
    });

    it('hands the bought budget of the send to the job, untouched', async () => {
      await service.createMessage(
        'user-1',
        {
          threadId: 'thread-1',
          content: 'How do heat pumps age?',
          researchMode: 'DEEP_RESEARCH',
          confirmedPaid: true,
          confirmedPriceMicroUsd: 5_000_000,
          budgetMicroUsd: 5_000_000,
          clientRequestId: REQUEST_ID,
        } as never,
        '',
      );

      expect(start.start).toHaveBeenCalledWith(
        expect.objectContaining({ confirmedPaid: true, budgetMicroUsd: 5_000_000 }),
      );
    });

    it('sends no budget when the send has none', async () => {
      await service.createMessage(
        'user-1',
        {
          threadId: 'thread-1',
          content: 'Q',
          researchMode: 'DEEP_RESEARCH',
          clientRequestId: REQUEST_ID,
        } as never,
        '',
      );

      expect(start.start.mock.calls[0]?.[0]).not.toHaveProperty('budgetMicroUsd');
    });

    it('hands the focus and the smaller-report choice of the send to the job', async () => {
      await service.createMessage(
        'user-1',
        {
          threadId: 'thread-1',
          content: 'How do heat pumps age?',
          researchMode: 'DEEP_RESEARCH',
          confirmedPaid: true,
          confirmedPriceMicroUsd: 1_000_000,
          clientRequestId: REQUEST_ID,
          focus: 'Only cold climates',
          smallerReport: true,
        } as never,
        '',
      );

      expect(start.start).toHaveBeenCalledWith(
        expect.objectContaining({ focus: 'Only cold climates', reportLength: 'SMALL' }),
      );
    });

    it('answers a retry of the same send with the stored message and starts nothing', async () => {
      start.replayOf.mockResolvedValue({ ...mockMessage, id: 'msg-first' });

      const result = await service.createMessage(
        'user-1',
        {
          threadId: 'thread-1',
          content: 'Q',
          researchMode: 'DEEP_RESEARCH',
          clientRequestId: REQUEST_ID,
        } as never,
        '',
      );

      expect(result.id).toBe('msg-first');
      expect(start.start).not.toHaveBeenCalled();
    });

    it('refuses a send with no written question (a voice note or attachment alone)', async () => {
      await expect(
        service.createMessage(
          'user-1',
          { threadId: 'thread-1', content: '', researchMode: 'DEEP_RESEARCH' } as never,
          '',
        ),
      ).rejects.toMatchObject({ code: 'DEEP_RESEARCH_NOT_AVAILABLE_HERE' });
      expect(start.start).not.toHaveBeenCalled();
    });

    it('refuses cleanly when the start manager is absent', async () => {
      Object.assign(service as unknown as Record<string, unknown>, {
        deepResearchStart: undefined,
      });
      await expect(
        service.createMessage(
          'user-1',
          { threadId: 'thread-1', content: 'Q?', researchMode: 'DEEP_RESEARCH' } as never,
          '',
        ),
      ).rejects.toMatchObject({ code: 'DEEP_RESEARCH_NOT_AVAILABLE_HERE' });
    });

    it('stops at the daily message limit before a job is started', async () => {
      messagesRepo.countUserMessagesToday.mockResolvedValue(12);
      await expect(
        service.createMessage(
          'user-1',
          { threadId: 'thread-1', content: 'Q?', researchMode: 'DEEP_RESEARCH' } as never,
          '',
        ),
      ).rejects.toMatchObject({ code: 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED' });
      expect(start.start).not.toHaveBeenCalled();
    });

    it('regenerate on a finished report rewrites it from the same job: no new job, no routing event', async () => {
      messagesRepo.findById.mockResolvedValue(report);
      vi.spyOn(
        service as unknown as { resolveRegenerationTarget: () => Promise<unknown> },
        'resolveRegenerationTarget',
      ).mockResolvedValue(turn);

      const result = await service.regenerateMessage('msg-report', 'user-1');

      expect(chat.rewrite).toHaveBeenCalledWith('user-1', 'msg-report');
      expect(result).toBe(turn);
      expect(start.start).not.toHaveBeenCalled();
      expect(rabbitMQ.publish).not.toHaveBeenCalled();
    });

    it('regenerate on any other answer of a Deep research turn is still refused with 409', async () => {
      messagesRepo.findById.mockResolvedValue({
        ...mockMessage,
        id: 'msg-sum',
        role: 'ASSISTANT',
        metadata: { type: 'deep_research_summary' },
      });
      vi.spyOn(
        service as unknown as { resolveRegenerationTarget: () => Promise<unknown> },
        'resolveRegenerationTarget',
      ).mockResolvedValue(turn);

      await expect(service.regenerateMessage('msg-sum', 'user-1')).rejects.toMatchObject({
        code: 'DEEP_RESEARCH_RERUN_NOT_SUPPORTED',
      });
      expect(chat.rewrite).not.toHaveBeenCalled();
    });

    it('edit and resend of a Deep research question starts a new job and replaces the old text only once it started', async () => {
      messagesRepo.findById.mockResolvedValue(turn);

      await service.editAndRerunMessage('msg-turn', 'user-1', 'A better question?');

      const input = start.start.mock.calls[0]?.[0] as {
        clientRequestId: string;
        topic: string;
        storeUserMessage: () => Promise<unknown>;
      };
      expect(input.clientRequestId).toMatch(/^[0-9a-f-]{36}$/u);
      expect(input.topic).toBe('A better question?');
      expect(messagesRepo.replaceContent).not.toHaveBeenCalled();
      expect(messagesRepo.deleteCreatedAfter).not.toHaveBeenCalled();

      await input.storeUserMessage();

      expect(messagesRepo.replaceContent.mock.calls[0]?.slice(0, 2)).toEqual([
        'msg-turn',
        'A better question?',
      ]);
      expect(messagesRepo.deleteCreatedAfter).toHaveBeenCalled();
    });

    it('edit and resend that the job start refuses loses nothing', async () => {
      messagesRepo.findById.mockResolvedValue(turn);
      start.start.mockRejectedValue(
        Object.assign(new Error('no credit'), { code: 'DEEP_RESEARCH_NO_CREDIT_OR_LIMIT' }),
      );

      await expect(service.editAndRerunMessage('msg-turn', 'user-1', 'Another?')).rejects.toThrow(
        'no credit',
      );

      expect(messagesRepo.replaceContent).not.toHaveBeenCalled();
      expect(messagesRepo.deleteCreatedAfter).not.toHaveBeenCalled();
    });
  });
});
