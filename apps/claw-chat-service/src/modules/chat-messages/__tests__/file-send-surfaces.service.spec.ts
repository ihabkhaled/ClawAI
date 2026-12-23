import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  type DeliverFileResponse,
  EventPattern,
  FileAction,
  type FileIntent,
  LinkFileResultCode,
  type TurnIntentPayload,
} from '@claw/shared-types';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';

import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { FileRenderClient } from '../clients/file-render.client';
import { GeneratedAssetClient } from '../clients/generated-asset.client';
import { LinkFileClient } from '../clients/link-file.client';
import { FILE_TURN_REPLIES } from '../../file-turn/constants/file-turn-replies.constants';
import { LINK_FILE_REPLIES } from '../constants/link-file-replies.constants';
import { ConsensusExecutionManager } from '../managers/consensus-execution.manager';
import { EscalationChainManager } from '../managers/escalation-chain.manager';
import { LinkFileTurnManager } from '../managers/link-file-turn.manager';
import { LongOutputManager } from '../managers/long-output.manager';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import { SurfaceFileTurnManager } from '../managers/surface-file-turn.manager';
import { ArchiveTurnManager } from '../managers/archive-turn.manager';
import { ContextAssemblyManager } from '../managers/context-assembly.manager';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { FileLibraryClient } from '../../file-turn/clients/file-library.client';
import { TurnIntentClient } from '../../file-turn/clients/turn-intent.client';
import { FileGenerationKind } from '../../file-turn/enums/file-generation-kind.enum';
import { FileTurnOutcomeKind } from '../../file-turn/enums/file-turn-outcome-kind.enum';
import { FileDispatchManager } from '../../file-turn/managers/file-dispatch.manager';
import { FileRefsManager } from '../../file-turn/managers/file-refs.manager';
import { FileTurnManager } from '../../file-turn/managers/file-turn.manager';
import type { FileTurnOutcome } from '../../file-turn/types/file-turn.types';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { AccessControlService } from '../services/access-control.service';
import { ChatMessagesService } from '../services/chat-messages.service';
import { ChatStreamService } from '../services/chat-stream.service';
import { NarrationService } from '../services/narration.service';
import { ResearchGateService } from '../services/research-gate.service';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import { parseLinkPlan } from '../utilities/link-file-planner.utility';
import { runWithDeepResearchSources } from '../utilities/deep-research-surface-scope.utility';

/**
 * Rule 59: Compare, Consensus and Escalation run the same linked or attached file step as normal
 * chat (ADR-315). A file request is answered once by the platform and no lane runs.
 */
const LINK = 'https://claw-ai.co/_next/image?url=%2Fclaw-hero.png&w=640&q=75';
const two = [
  { provider: 'GEMINI', model: 'model-a' },
  { provider: 'OPENAI', model: 'model-b' },
];

type Surface = {
  name: string;
  manager: unknown;
  method: string;
  send: (service: ChatMessagesService, body: Record<string, unknown>) => Promise<unknown>;
  body: (content: string) => Record<string, unknown>;
};

const surfaces: Surface[] = [
  {
    name: 'Compare',
    manager: ParallelExecutionManager,
    method: 'executeParallel',
    send: (s, b) => s.createParallelMessage('u1', b as never, 'token'),
    body: (content) => ({ content, models: two }),
  },
  {
    name: 'Consensus',
    manager: ConsensusExecutionManager,
    method: 'executeConsensus',
    send: (s, b) => s.createConsensusMessage('u1', b as never, 'token'),
    body: (content) => ({ content, models: two }),
  },
  {
    name: 'Escalation',
    manager: EscalationChainManager,
    method: 'executeEscalationChain',
    send: (s, b) => s.createEscalationChainMessage('u1', b as never, 'token'),
    body: (content) => ({
      content,
      chain: two.map((step) => ({ ...step, researchMode: ResearchMode.NONE })),
    }),
  },
];

const delivered: DeliverFileResponse = {
  code: LinkFileResultCode.DELIVERED,
  sourceName: 'claw-hero.png',
  output: { fileId: 'out-1', filename: 'claw-hero.png', mimeType: 'image/png', sizeBytes: 9 },
};

const stored = { filename: 'mine.docx', mimeType: 'application/octet-stream', sizeBytes: 9 };
const assembled = {
  threadMessages: [],
  fileIds: [],
  memories: [],
  contextPackItems: [],
  memoryCount: 0,
  contextPackItemCount: 0,
};
const thread = { id: 't9', userId: 'u1', title: 'Files' };
const written = {
  content: 'Your file is ready.',
  provider: 'FILE_GENERATION',
  model: 'auto',
  latencyMs: 5,
  fileGenerationId: 'gen-1',
};

/** What routing reads: the same payload it puts on `message.routed` for normal chat. */
function reading(file: Partial<FileIntent>): TurnIntentPayload {
  return {
    kind: 'FILE',
    confidence: 0.9,
    source: 'MODEL',
    file: {
      action: FileAction.CREATE,
      sources: [],
      outputFormats: [],
      ops: [],
      ambiguity: null,
      refusal: null,
      language: 'en',
      confidence: 0.9,
      ...file,
    },
  } as TurnIntentPayload;
}

function inertDouble(): object {
  return new Proxy(
    {},
    {
      get: (_target, property) =>
        property === 'then' ? undefined : vi.fn().mockResolvedValue(undefined),
    },
  );
}

async function build(
  surface: Surface,
  plan: Record<string, unknown> | null,
  options: {
    history?: unknown[];
    result?: DeliverFileResponse;
    intent?: TurnIntentPayload;
    outcome?: FileTurnOutcome;
    brokerDown?: boolean;
  } = {},
) {
  const run = vi.fn().mockResolvedValue({ messageId: 'ran', threadId: 't9' });
  const deliver = vi.fn().mockResolvedValue(options.result ?? delivered);
  const askPlanner = vi.fn(async () =>
    plan === null ? null : parseLinkPlan(JSON.stringify(plan)),
  );
  // Oldest first; the repository below hands them out newest first.
  const rows: Record<string, unknown>[] = [...(options.history ?? [])].reverse() as never;
  const create = vi.fn(async (row: Record<string, unknown>) => {
    const saved = { createdAt: new Date(), id: `m-${String(row['role'])}`, ...row };
    rows.push(saved);
    return saved;
  });
  const publishConfirmed = vi.fn(async (_pattern: unknown, _turn: unknown) => {
    if (options.brokerDown === true) {
      throw new Error('RabbitMQ confirmed publisher is unavailable');
    }
  });
  const emitCompletion = vi.fn();
  // File steps ride the progress panel (fileStepSink): the real ChatStreamService has this method.
  const emitProgressStage = vi.fn();
  const narrationLog: string[] = [];
  const narrationStore = {
    del: async () => void (narrationLog.length = 0),
    eval: async (
      _script: unknown,
      _keys: unknown,
      _log: unknown,
      _dedupe: unknown,
      entry: string,
    ) => (narrationLog.push(entry) > 0 ? 1 : 0),
    lrange: async () => [...narrationLog],
  };
  const read = vi.fn(async (_question: unknown) => options.intent);
  const dispatch = vi.fn(async () => options.outcome);
  const execute = vi.fn(async (..._call: unknown[]) => written);
  const reference = await Test.createTestingModule({
    providers: [
      ChatMessagesService,
      StreamCancellationService,
      SurfaceFileTurnManager,
      LinkFileTurnManager,
      FileTurnManager,
      FileRefsManager,
      { provide: ArchiveTurnManager, useValue: { handle: async () => null } },
      { provide: TurnIntentClient, useValue: { read } },
      { provide: FileLibraryClient, useValue: { info: async () => stored } },
      { provide: FileDispatchManager, useValue: { run: dispatch } },
      { provide: RabbitMQService, useValue: { publishConfirmed, publish: vi.fn(async () => {}) } },
      {
        provide: ContextAssemblyManager,
        useValue: {
          assemble: vi.fn(async () => assembled),
          injectedMemories: () => [],
        },
      },
      // The real narration log on an in-memory list: a stale hand-made stub is how this spec missed `reset`.
      NarrationService,
      { provide: RedisService, useValue: { getClient: () => narrationStore } },
      { provide: ChatExecutionManager, useValue: { execute } },
      { provide: LongOutputManager, useValue: { isCut: () => false } },
      { provide: surface.manager as never, useValue: { [surface.method]: run } },
      { provide: LinkFileClient, useValue: { deliver } },
      { provide: FileRenderClient, useValue: {} },
      { provide: GeneratedAssetClient, useValue: {} },
      { provide: ResearchGateService, useValue: { askPlanner } },
      { provide: CachedSettingsReader, useValue: { get: (d: { default: unknown }) => d.default } },
      {
        provide: ChatStreamService,
        useValue: {
          emitCompletion,
          emitProgressStage,
          emitNarration: vi.fn(),
          emitRequestAccepted: vi.fn(),
          emitError: vi.fn(),
        },
      },
      {
        provide: ChatThreadsRepository,
        useValue: {
          findById: vi.fn(async (id: string) => (id === 't9' ? thread : null)),
          create: vi.fn(async () => thread),
          update: vi.fn(async () => ({})),
        },
      },
      {
        provide: ChatMessagesRepository,
        useValue: {
          countUserMessagesToday: vi.fn(async () => 0),
          // Newest first, as the repository returns it.
          findRecentByThreadId: vi.fn(async () => [...rows].reverse()),
          hasAnswerSince: vi.fn(async () => false),
          create,
        },
      },
      {
        provide: AccessControlService,
        useValue: {
          assertCanSendMessage: vi.fn(async () => null),
          assertResearchAccess: vi.fn(async () => {}),
          hasResearchAccess: vi.fn(async () => true),
          assertCanUseLabModel: vi.fn(async () => {}),
        },
      },
    ],
  })
    .useMocker(() => inertDouble())
    .compile();
  const service = reference.get(ChatMessagesService);
  const send = (content: string, more: Record<string, unknown> = {}) =>
    surface.send(service, { ...surface.body(content), ...more });
  /** The broker delivers what the send queued, as JSON, possibly to another replica. */
  const deliverTurn = async (): Promise<void> => {
    for (const [pattern, turn] of publishConfirmed.mock.calls) {
      expect(pattern).toBe(EventPattern.MESSAGE_ROUTED);
      await service['onMessageRouted'](JSON.parse(JSON.stringify(turn)));
    }
  };
  /** The one answer of the turn: a second one means that something after it failed. */
  const answerRow = (): Record<string, unknown> | undefined => {
    const answers = rows.filter((row) => row['role'] === 'ASSISTANT' && row['threadId'] === 't9');
    expect(answers).toHaveLength(1);
    return answers.at(0);
  };
  return {
    deliverTurn,
    answerRow,
    publishConfirmed,
    send,
    run,
    deliver,
    askPlanner,
    create,
    emitCompletion,
    emitProgressStage,
    read,
    dispatch,
    execute,
  };
}

const PNG = { action: 'DELIVER', source: 'LINK', format: 'png', language: 'en' };

describe.each(surfaces)('a file request on $name', (surface) => {
  it('hands back the file once and runs no model', async () => {
    const built = await build(surface, PNG);
    const { send, run, deliver, create, emitCompletion, emitProgressStage } = built;

    const answer = await send(`${LINK} give me this image as png`);

    // Answered with the message stored and nothing made yet: the work is not inside this request.
    const [user] = create.mock.calls.at(0) ?? [];
    expect(user).toMatchObject({ role: 'USER', content: `${LINK} give me this image as png` });
    expect(answer).toMatchObject({ fileAnswer: true, threadId: 't9', messageId: user?.['id'] });
    expect(deliver).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledOnce();

    await built.deliverTurn();

    expect(run).not.toHaveBeenCalled();
    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({
      url: LINK,
      format: 'png',
      reservation: { userMessageId: user?.['id'], operationIndex: 0 },
    });
    expect(built.answerRow()).toMatchObject({
      role: 'ASSISTANT',
      provider: 'CLAW',
      content: LINK_FILE_REPLIES.en.delivered.replace('{name}', 'claw-hero.png'),
      metadata: { deliveredFileIds: ['out-1'], linkFile: { code: 'DELIVERED' } },
    });
    expect(emitCompletion).toHaveBeenCalledWith('t9', 'CLAW', 'link-file');
    // The steps of the work reached the progress panel (the stream must offer emitProgressStage).
    expect(emitProgressStage).toHaveBeenCalledWith(
      't9',
      expect.anything(),
      expect.objectContaining({ stageId: expect.stringMatching(/^file-turn:/u) }),
    );
  });

  it('reads a bare follow-up against the earlier file in the thread', async () => {
    const earlier = { role: 'USER', content: 'mine', metadata: { fileIds: ['up-1'] } };
    const { send, run, deliver, deliverTurn } = await build(surface, PNG, { history: [earlier] });

    await send('png please');
    await deliverTurn();

    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({ fileId: 'up-1' });
    expect(run).not.toHaveBeenCalled();
  });

  it('says a refusal plainly and still runs no model', async () => {
    const { send, run, deliverTurn, answerRow } = await build(surface, PNG, {
      result: { code: LinkFileResultCode.BLOCKED_ADDRESS, sourceName: '' },
    });

    await send('http://127.0.0.1/a.png give me this');
    await deliverTurn();

    expect(run).not.toHaveBeenCalled();
    expect(answerRow()).toMatchObject({
      content: LINK_FILE_REPLIES.en.BLOCKED_ADDRESS,
    });
  });

  it.each([
    ['a question about the link', `${LINK} what is in this picture?`, { action: 'NONE' }],
    ['a question with no link', 'compare tea and coffee', PNG],
    ['a thank-you with an emoji only', '🙏', PNG],
  ])('%s runs the models as before', async (_label, content, plan) => {
    const { send, run, deliver, create, publishConfirmed } = await build(surface, plan);

    const answer = await send(content);

    expect(run).toHaveBeenCalledOnce();
    expect(deliver).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(publishConfirmed).not.toHaveBeenCalled();
    expect(answer).not.toHaveProperty('fileAnswer');
  });

  it('a new file is written once, by the file lane, and no lane of the surface runs', async () => {
    const work = {
      format: 'XLSX',
      kind: FileGenerationKind.DOCUMENT,
      request: 'a budget sheet',
      locale: 'en' as const,
      notes: [],
      operationIndex: 0,
    };
    const { send, run, execute, answerRow, deliverTurn, read } = await build(surface, null, {
      intent: reading({ outputFormats: ['xlsx'] }),
      outcome: { kind: FileTurnOutcomeKind.WORK, work, fileIds: [] },
    });

    const answer = await send('a budget sheet');
    expect(execute).not.toHaveBeenCalled();
    await deliverTurn();

    expect(read.mock.calls.at(0)?.at(0)).toMatchObject({
      message: 'a budget sheet',
      fileManifest: { items: [] },
    });
    expect(run).not.toHaveBeenCalled();
    expect(execute).toHaveBeenCalledOnce();
    const [route, context] = execute.mock.calls.at(0) ?? [];
    expect(route).toMatchObject({ selectedProvider: 'FILE_GENERATION' });
    expect(context).toMatchObject({ fileWork: work });
    expect(answerRow()).toMatchObject({
      provider: 'FILE_GENERATION',
      metadata: { generationId: 'gen-1' },
    });
    expect(answer).toMatchObject({ fileAnswer: true });
  });

  it('reads the message with the files of the thread, never with their ids', async () => {
    const earlier = { role: 'USER', content: 'mine', metadata: { fileIds: ['up-1'] } };
    const { send, read } = await build(surface, null, {
      history: [earlier],
      intent: reading({ action: FileAction.ANSWER_ONLY }),
    });

    await send('what does it say?');

    const question = JSON.stringify(read.mock.calls.at(0)?.at(0));
    expect(question).toContain('mine.docx');
    expect(question).not.toContain('up-1');
  });

  it('tells routing what is attached, as normal chat does', async () => {
    const { send, read } = await build(surface, null, {
      intent: reading({ action: FileAction.ANSWER_ONLY }),
    });

    await send('make it a pdf', { fileIds: ['up-1'] });

    expect(read.mock.calls.at(0)?.at(0)).toMatchObject({
      attachmentMimeTypes: ['application/octet-stream'],
    });
  });

  it('a file request the broker did not take still gets an answer', async () => {
    const { send, answerRow, emitCompletion, deliver } = await build(surface, PNG, {
      brokerDown: true,
    });

    const answer = await send(`${LINK} png`);

    expect(answer).toMatchObject({ fileAnswer: true });
    expect(deliver).not.toHaveBeenCalled();
    expect(answerRow()?.['content']).toBe(FILE_TURN_REPLIES.en.notFinished);
    expect(emitCompletion).toHaveBeenCalledOnce();
  });

  it('a writer that throws leaves an answer, never a message with none', async () => {
    const { send, execute, answerRow, deliverTurn } = await build(surface, null, {
      intent: reading({ outputFormats: ['xlsx'] }),
      outcome: {
        kind: FileTurnOutcomeKind.WORK,
        work: {
          format: 'XLSX',
          kind: FileGenerationKind.DOCUMENT,
          request: 'a budget sheet',
          locale: 'en',
          notes: [],
          operationIndex: 0,
        },
        fileIds: [],
      },
    });
    execute.mockRejectedValue(new Error('every writer is down'));

    await send('a budget sheet');
    await deliverTurn();

    expect(answerRow()).toMatchObject({ role: 'ASSISTANT', content: expect.any(String) });
  });

  it('plain talk read as talk runs the models', async () => {
    const { send, run, create, dispatch } = await build(surface, null, {
      intent: reading({ action: FileAction.ANSWER_ONLY }),
    });

    await send('thanks, that pdf was great');

    expect(run).toHaveBeenCalledOnce();
    expect(dispatch).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('a run made from Deep research sources never turns into a file send', async () => {
    const { send, run, askPlanner } = await build(surface, PNG);

    await runWithDeepResearchSources({} as never, () => send(`${LINK} png`));

    expect(askPlanner).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledOnce();
  });
});
