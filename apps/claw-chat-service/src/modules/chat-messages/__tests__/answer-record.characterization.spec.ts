/**
 * How a finished answer is described: the stored assistant row, the
 * `message.completed` and `message.feedback_set` events, the research record
 * read from the user turn. Written against ChatMessagesService before those
 * builders moved out of it, and driven only through members that stayed, so it
 * proves the move changed nothing.
 */
import { EventPattern } from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { MAX_STORED_REASONING_CHARS } from '../constants/stored-reasoning.constants';
import { ChatMessagesService } from '../services/chat-messages.service';
import type { LlmResponse, MessageRoutedData } from '../types/execution.types';

const gatewayRun = vi.fn();
vi.mock('../utilities/research-gateway.utility', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  gatewayRun: (...args: unknown[]) => gatewayRun(...args),
}));

type Row = Record<string, unknown>;

type Internals = {
  storeAssistantResponse: (
    payload: MessageRoutedData,
    llm: LlmResponse,
    contextMetadata?: Row,
    userMetadata?: Row | null,
    contextSave?: Row,
    extra?: Row,
  ) => Promise<unknown>;
  publishMessageCompleted: (
    payload: MessageRoutedData,
    assistant: Row,
    llm: LlmResponse,
    thread: Row | null,
    messages: Row[],
    overrides?: Row,
  ) => void;
  runLlmAndStore: (...args: unknown[]) => Promise<void>;
};

function build() {
  const repository = {
    create: vi.fn(async (data: Row) => ({ id: 'a1', ...data })),
    findById: vi.fn(),
    updateFeedback: vi.fn(),
  };
  const threads = { findById: vi.fn() };
  const rabbit = { publish: vi.fn().mockResolvedValue(undefined) };
  const execution = { execute: vi.fn().mockRejectedValue(new Error('stop here')) };
  const stream = { emitResearchStarted: vi.fn(), emitResearchCompleted: vi.fn() };
  const narration = { read: vi.fn().mockResolvedValue([]) };
  const orchestrator = { narratePagesRead: vi.fn().mockResolvedValue(undefined) };
  const ctor = ChatMessagesService as unknown as new (...args: unknown[]) => ChatMessagesService;
  const args: unknown[] = new Array(22).fill({});
  args[0] = repository;
  args[1] = threads;
  args[2] = execution;
  args[14] = stream;
  args[16] = rabbit;
  args[20] = orchestrator;
  args[21] = narration;
  const service = new ctor(...args);
  return {
    service,
    internals: service as unknown as Internals,
    repository,
    threads,
    rabbit,
    execution,
    stream,
    narration,
  };
}

const routed = (over: Partial<MessageRoutedData> = {}): MessageRoutedData =>
  ({
    messageId: 'u1',
    threadId: 't1',
    routingMode: 'MANUAL_MODEL',
    selectedProvider: 'OPENAI',
    selectedModel: 'gpt-4o',
    ...over,
  }) as MessageRoutedData;

const answer = (over: Partial<LlmResponse> = {}): LlmResponse =>
  ({
    content: 'hello',
    provider: 'OPENAI',
    model: 'gpt-4o',
    inputTokens: 3,
    outputTokens: 4,
    latencyMs: 5,
    usedFallback: false,
    ...over,
  }) as LlmResponse;

const bundleMetadata = (over: Row = {}): Row => ({
  modelDisplayName: 'GPT-4o',
  research: {
    runId: 'run-1',
    mode: 'SEARCH_FETCH',
    bundle: {
      intent: 'the question',
      toolsUsed: ['web_search', 'web_fetch', 'web_fetch', 7],
      helperModels: ['helper', 9],
      warnings: ['slow', 3],
      items: [
        {
          title: 'A',
          url: 'https://a.test',
          snippet: 's',
          extracted: 'x',
          confidence: 0.5,
          source: 'fetch',
        },
        { url: 'https://b.test', source: 'search' },
        { source: 'scrape' },
        null,
      ],
    },
    ...over,
  },
});

async function storedMetadata(
  h: ReturnType<typeof build>,
  llm: LlmResponse,
  payload: MessageRoutedData = routed(),
  userMetadata: Row | null = null,
  rest: { context?: Row; contextSave?: Row; extra?: Row } = {},
): Promise<Row> {
  await h.internals.storeAssistantResponse(
    payload,
    llm,
    rest.context,
    userMetadata,
    rest.contextSave,
    rest.extra,
  );
  return h.repository.create.mock.calls.at(-1)?.[0]['metadata'] as Row;
}

const step = (label: string, description: string, actorType: string, actorName: string): Row => ({
  label,
  description,
  actorType,
  actorName,
  status: 'completed',
});

describe('the stored answer', () => {
  let h: ReturnType<typeof build>;

  beforeEach(() => {
    h = build();
  });

  it('a plain manual answer stores exactly its provenance, roadmap and steps', async () => {
    const metadata = await storedMetadata(h, answer());

    expect(metadata).toEqual({
      sourceMessageId: 'u1',
      requestedRoutingMode: 'MANUAL_MODEL',
      requestedProvider: 'OPENAI',
      requestedModel: 'gpt-4o',
      respondedProvider: 'OPENAI',
      respondedModel: 'gpt-4o',
      tokenContext: 'CHAT',
      routeRoadmap: {
        routingMode: 'MANUAL_MODEL',
        routerModel: null,
        selectedProvider: 'OPENAI',
        selectedModel: 'gpt-4o',
        finalProvider: 'OPENAI',
        finalModel: 'gpt-4o',
        finalDisplayName: 'gpt-4o',
        steps: [{ stage: 'execution', provider: 'OPENAI', model: 'gpt-4o', displayName: 'gpt-4o' }],
        research: null,
        confidence: null,
        costClass: null,
      },
      progressSummary: [
        step(
          'Request accepted',
          'Claw received your message and queued execution.',
          'request',
          'Claw',
        ),
        step('Model selected', 'OPENAI/gpt-4o prepared the response.', 'model', 'OPENAI / gpt-4o'),
        step(
          'Response complete',
          'The final answer was stored successfully.',
          'model',
          'OPENAI / gpt-4o',
        ),
      ],
    });
  });

  it('an AUTO researched and judged answer adds router, research and judge steps', async () => {
    const metadata = await storedMetadata(
      h,
      answer({
        judgeRefereeMetadata: { judgeDecision: 'APPROVE', judgeModel: 'judge-1' },
      } as Partial<LlmResponse>),
      routed({
        routingMode: 'AUTO',
        routerModel: 'router-1',
        confidence: 0.9,
        costClass: 'LOW',
      } as Partial<MessageRoutedData>),
      bundleMetadata(),
    );

    const roadmap = metadata['routeRoadmap'] as Row;
    expect(roadmap['steps']).toEqual([
      { stage: 'router', provider: 'local-ollama', model: 'router-1', displayName: 'router-1' },
      { stage: 'decision', provider: 'OPENAI', model: 'gpt-4o' },
      {
        stage: 'research',
        provider: 'research-service',
        model: 'SEARCH_FETCH',
        displayName: 'Research workflow',
        description: '4 evidence items collected',
      },
      { stage: 'execution', provider: 'OPENAI', model: 'gpt-4o', displayName: 'gpt-4o' },
    ]);
    expect(roadmap['confidence']).toBe(0.9);
    expect(roadmap['costClass']).toBe('LOW');
    expect(roadmap['research']).toEqual({
      runId: 'run-1',
      workflow: 'SEARCH_FETCH',
      toolsUsed: ['web_search', 'web_fetch', 'web_fetch'],
      helperModels: ['helper'],
      itemCount: 4,
      warningCount: 2,
      fetchStrategies: [],
    });
    expect((metadata['progressSummary'] as Row[]).map((entry) => entry['label'])).toEqual([
      'Request accepted',
      'Routing request',
      'Gathering evidence',
      'Model selected',
      'Verifying answer',
      'Response complete',
    ]);
    expect((metadata['progressSummary'] as Row[])[1]?.['actorName']).toBe('router-1');
    expect((metadata['progressSummary'] as Row[])[2]?.['description']).toBe(
      '4 evidence items collected with web_search, web_fetch, web_fetch.',
    );
    expect((metadata['progressSummary'] as Row[])[4]).toEqual(
      step('Verifying answer', 'Judge decision: APPROVE.', 'judge', 'judge-1'),
    );
    expect(metadata['judgeDecision']).toBe('APPROVE');
    expect(metadata['requestedModelDisplayName']).toBe('GPT-4o');
  });

  it('an AUTO turn with no router model and an empty research run names the fallbacks', async () => {
    const metadata = await storedMetadata(h, answer(), routed({ routingMode: 'AUTO' }), {
      research: { bundle: {} },
    });

    const progress = metadata['progressSummary'] as Row[];
    expect(progress[1]?.['actorName']).toBe('Auto router');
    expect(progress[2]?.['description']).toBe('0 evidence items collected with research tools.');
    expect((metadata['routeRoadmap'] as Row)['research']).toMatchObject({
      runId: 'unknown',
      workflow: 'unknown',
    });
    expect(metadata['researchTranscript']).toBeUndefined();
  });

  it('keeps every optional part an answer carries', async () => {
    const metadata = await storedMetadata(
      h,
      answer({
        reasoning: '  because  ',
        pickedModelFallback: { requested: 'x' },
        creditFallback: { from: 'y' },
        fileDelivery: [{ fileId: 'f' }],
        helperExecutions: [{ model: 'vision' }],
        videoObservations: [{ fileId: 'v' }],
        imageObservations: [{ fileId: 'i' }],
        paygClamped: true,
        toolTranscript: { turns: [] },
        finishReason: 'length',
        reRouted: true,
        originalProvider: 'GEMINI',
        originalModel: 'g',
        originalScore: 0.1,
        reRouteAttempts: 2,
        reRouteReasons: ['weak'],
        fastPathUsed: true,
        fastPathEscalated: true,
        executionPath: 'FAST',
        targetLatencyMs: 900,
        tokenContext: 'REGENERATE',
        tokenEstimated: false,
        tokenSource: 'NATIVE',
        workflow: 'SEARCH_FIRST',
        workflowReason: 'fresh facts',
        searchFirst: { applied: true },
      } as unknown as Partial<LlmResponse>),
      routed(),
      null,
      {
        context: { memoryCount: 2, fileIds: ['f'], citations: [{ index: 1 }] },
        contextSave: { id: 'save-1' },
        extra: { added: 'last' },
      },
    );

    expect(metadata).toMatchObject({
      contextSave: { id: 'save-1' },
      memoryCount: 2,
      fileIds: ['f'],
      citations: [{ index: 1 }],
      reasoning: 'because',
      pickedModelFallback: { requested: 'x' },
      creditFallback: { from: 'y' },
      fileDelivery: [{ fileId: 'f' }],
      helperExecutions: [{ model: 'vision' }],
      videoObservations: [{ fileId: 'v' }],
      imageObservations: [{ fileId: 'i' }],
      paygClamped: true,
      toolTranscript: { turns: [] },
      truncatedAtContextLimit: true,
      reRouted: true,
      originalProvider: 'GEMINI',
      originalModel: 'g',
      originalScore: 0.1,
      reRouteAttempts: 2,
      reRouteReasons: ['weak'],
      fastPathUsed: true,
      fastPathEscalated: true,
      executionPath: 'FAST',
      targetLatencyMs: 900,
      tokenContext: 'REGENERATE',
      tokenEstimated: false,
      tokenSource: 'NATIVE',
      workflow: 'SEARCH_FIRST',
      workflowReason: 'fresh facts',
      searchFirst: { applied: true },
      added: 'last',
    });
  });

  it('takes the workflow from the routed payload and drops empty citations', async () => {
    const metadata = await storedMetadata(
      h,
      answer({ fileDelivery: [] }),
      routed({
        selectedWorkflow: 'DIRECT',
        workflowReason: 'simple',
      } as Partial<MessageRoutedData>),
      null,
      { context: { memoryCount: 0, fileIds: undefined } },
    );

    expect(metadata).toMatchObject({
      memoryCount: 0,
      workflow: 'DIRECT',
      workflowReason: 'simple',
    });
    expect(metadata).not.toHaveProperty('citations');
    expect(metadata).not.toHaveProperty('fileDelivery');
    expect(metadata).not.toHaveProperty('searchFirst');
  });

  it('cuts reasoning at the stored limit and says so', async () => {
    const metadata = await storedMetadata(
      h,
      answer({ reasoning: 'r'.repeat(MAX_STORED_REASONING_CHARS + 10) }),
    );

    expect(metadata['reasoning']).toBe(`${'r'.repeat(MAX_STORED_REASONING_CHARS)}\n\n…`);
  });

  it('an empty answer stores the warning text and marks it', async () => {
    const metadata = await storedMetadata(h, answer({ content: '   ' }));

    expect(metadata['emptyContent']).toBe(true);
    expect(h.repository.create.mock.calls[0]?.[0]['content']).toBe(
      'Warning: no visible final answer was produced for this reply. Please regenerate to retry.',
    );
  });

  it('stores the narrated work log with the answer', async () => {
    h.narration.read.mockResolvedValue([{ text: 'read 3 pages' }]);

    const metadata = await storedMetadata(h, answer());

    expect(metadata['narration']).toEqual([{ text: 'read 3 pages' }]);
  });

  it.each([
    [{ imageGenerationId: 'g1' }, { type: 'image_generation', generationId: 'g1' }],
    [{ videoGenerationId: 'g2' }, { type: 'video_generation', generationId: 'g2' }],
    [{ fileGenerationId: 'g3' }, { type: 'file_generation', generationId: 'g3' }],
    [
      { planFeatureRefusal: { feature: 'video' } },
      { type: 'plan_feature_disabled', planFeature: 'video' },
    ],
    [{ imageMaskRefusal: { code: 'BAD' } }, { maskRefusalCode: 'BAD' }],
    [
      { imageMaskRefusal: { code: 'IMAGE_TOO_MANY_REFERENCES', max: 4 } },
      { maskRefusalCode: 'IMAGE_TOO_MANY_REFERENCES', refusalMax: 4 },
    ],
    [{ fileLimit: { limit: 1 } }, { type: 'file_limit', fileLimit: { limit: 1 } }],
  ])('describes a generation answer %j', async (fields, expected) => {
    const metadata = await storedMetadata(h, answer(fields as unknown as Partial<LlmResponse>));

    expect(metadata).toMatchObject(expected);
  });

  it.each([{ imageGenerationId: 'g' }, { videoGenerationId: 'g' }, { fileGenerationId: 'g' }])(
    'records no token usage for a generation %j',
    async (fields) => {
      const metadata = await storedMetadata(h, answer(fields));

      expect(metadata).not.toHaveProperty('tokenContext');
    },
  );
});

describe('the research record copied onto the answer', () => {
  let h: ReturnType<typeof build>;

  beforeEach(() => {
    h = build();
  });

  it('synthesizes a transcript from the stored bundle', async () => {
    const user = bundleMetadata();

    const metadata = await storedMetadata(h, answer(), routed(), user);

    expect(metadata['research']).toBe(user['research']);
    expect(metadata['researchTranscript']).toEqual({
      mode: ResearchMode.SEARCH_FETCH,
      query: 'the question',
      sources: [
        {
          title: 'A',
          url: 'https://a.test',
          snippet: 's',
          extracted: 'x',
          score: 0.5,
          source: 'fetch',
        },
        { title: 'https://b.test', url: 'https://b.test', source: 'search' },
        { title: '', url: '', source: 'scrape' },
      ],
      latencyMs: 0,
      warnings: ['slow'],
      searchRequestCount: 1,
      fetchRequestCount: 2,
      pagesRead: 2,
      linksFound: 1,
    });
  });

  it('prefers a transcript the user turn already carries', async () => {
    const transcript = { mode: 'SEARCH', sources: [] };

    const metadata = await storedMetadata(h, answer(), routed(), {
      ...bundleMetadata(),
      researchTranscript: transcript,
    });

    expect(metadata['researchTranscript']).toBe(transcript);
  });

  it('writes an empty transcript when the run has no bundle', async () => {
    const metadata = await storedMetadata(h, answer(), routed(), {
      modelDisplayName: 'Shown name',
      research: { mode: 'SEARCH_EXTRACT' },
    });

    expect(metadata['researchTranscript']).toEqual({
      mode: ResearchMode.SEARCH_EXTRACT,
      query: 'Shown name',
      sources: [],
      latencyMs: 0,
      warnings: [],
      searchRequestCount: 0,
      fetchRequestCount: 0,
      pagesRead: 0,
      linksFound: 0,
    });
  });

  it.each([
    ['NONE', ResearchMode.NONE],
    ['SEARCH', ResearchMode.SEARCH],
    ['SEARCH_FETCH', ResearchMode.SEARCH_FETCH],
    ['SITE_CRAWL', ResearchMode.SEARCH],
  ])('maps the stored mode %s to %s, with no items', async (stored, mode) => {
    const metadata = await storedMetadata(h, answer(), routed(), {
      research: { mode: stored, bundle: { items: 'not a list' } },
    });

    expect(metadata['researchTranscript']).toMatchObject({ mode, query: '', sources: [] });
  });

  it.each([null, {}, { research: 'text' }, { research: { bundle: {} } }])(
    'writes no transcript for %j',
    async (user) => {
      const metadata = await storedMetadata(h, answer(), routed(), user);

      expect(metadata).not.toHaveProperty('researchTranscript');
    },
  );

  const run = async (userMetadata: Row | null): Promise<unknown> => {
    await expect(
      h.internals.runLlmAndStore(
        routed(),
        routed(),
        { threadMessages: [] },
        undefined,
        undefined,
        null,
        [],
        userMetadata,
      ),
    ).rejects.toThrow('stop here');
    return h.execution.execute.mock.calls.at(-1)?.[3];
  };

  it('hands the model the crawled pages of a SITE_CRAWL run', async () => {
    const crawl = await run({
      research: {
        mode: 'SITE_CRAWL',
        bundle: {
          items: [
            { url: 'https://a.test', title: 'A', snippet: 'body' },
            { url: 'https://b.test' },
            { title: 'no url' },
            null,
          ],
        },
      },
    });

    expect(crawl).toEqual({
      pages: [
        { url: 'https://a.test', title: 'A', content: 'body' },
        { url: 'https://b.test', title: null, content: '' },
      ],
    });
  });

  it.each([
    null,
    {},
    { research: { mode: 'SEARCH_FETCH', bundle: { items: [{ url: 'u' }] } } },
    { research: { mode: 'SITE_CRAWL' } },
    { research: { mode: 'SITE_CRAWL', bundle: { items: [] } } },
  ])('offers no crawled pages for %j', async (userMetadata) => {
    await expect(run(userMetadata)).resolves.toBeUndefined();
  });

  it.each([
    [
      {
        toolsUsed: ['web_search', 1],
        helperModels: ['m', null],
        items: [{}, {}],
        warnings: ['w'],
      },
      [2, ['web_search']],
    ],
    [{}, [0, []]],
  ])('announces a finished research run from its bundle %j', async (bundle, [count, tools]) => {
    gatewayRun.mockResolvedValue({ id: 'run-9', workflow: 'SEARCH_ONLY', bundle });
    (
      h.internals as unknown as { standaloneSearchQuery: () => Promise<string> }
    ).standaloneSearchQuery = async () => 'news';

    await h.service.runResearchForIntent('user-1', 'token', 't1', 'news', {
      mode: ResearchMode.SEARCH,
    });

    expect(h.stream.emitResearchCompleted).toHaveBeenCalledWith('t1', count, tools, []);
  });
});

describe('the events an answer publishes', () => {
  let h: ReturnType<typeof build>;
  const assistant = { id: 'a1', content: 'hello', metadata: null };
  const messages = [
    { role: 'USER', content: 'first' },
    { role: 'USER', content: 'last question' },
    { role: 'ASSISTANT', content: 'x' },
  ];

  beforeEach(() => {
    h = build();
  });

  const published = (): Row => h.rabbit.publish.mock.calls.at(-1)?.[1] as Row;

  it('message.completed for a plain answer', () => {
    h.internals.publishMessageCompleted(
      routed({ detectedCategory: 'coding' } as Partial<MessageRoutedData>),
      assistant,
      // What a helper saw in an attachment stays in the thread: memory-service never gets it.
      answer({ imageObservations: [{ fileId: 'i', text: 'seen' }] } as Partial<LlmResponse>),
      null,
      messages,
    );

    expect(h.rabbit.publish.mock.calls[0]?.[0]).toBe(EventPattern.MESSAGE_COMPLETED);
    expect(published()).toEqual({
      messageId: 'u1',
      threadId: 't1',
      assistantMessageId: 'a1',
      userId: undefined,
      useMemory: true,
      provider: 'OPENAI',
      model: 'gpt-4o',
      inputTokens: 3,
      outputTokens: 4,
      latencyMs: 5,
      usedFallback: false,
      routingMode: 'MANUAL_MODEL',
      detectedCategory: 'coding',
      content: 'hello',
      userContent: 'last question',
      timestamp: expect.any(String),
      executionSuccess: true,
      finalStatus: 'completed',
      tokenContext: 'CHAT',
    });
  });

  it('message.completed reports a stopped answer as cancelled, not completed', () => {
    h.internals.publishMessageCompleted(
      routed({ detectedCategory: 'coding' } as Partial<MessageRoutedData>),
      assistant,
      answer({ finishReason: 'cancelled' } as Partial<LlmResponse>),
      null,
      messages,
    );

    expect(published()).toMatchObject({ executionSuccess: true, finalStatus: 'cancelled' });
  });

  it('an explicit outcome override still wins over a stopped answer', () => {
    h.internals.publishMessageCompleted(
      routed({ detectedCategory: 'coding' } as Partial<MessageRoutedData>),
      assistant,
      answer({ finishReason: 'cancelled' } as Partial<LlmResponse>),
      null,
      messages,
      { executionSuccess: false, finalStatus: 'failed', errorMessage: 'boom' },
    );

    expect(published()).toMatchObject({ finalStatus: 'failed', errorMessage: 'boom' });
  });

  it('message.completed carries re-route, judge, fast path and failure outcome', () => {
    h.internals.publishMessageCompleted(
      routed({ routerModel: 'router-1' }),
      assistant,
      answer({
        reRouted: true,
        originalProvider: 'GEMINI',
        originalModel: 'g',
        reRouteAttempts: 1,
        fastPathUsed: true,
        tokenContext: 'REGENERATE',
        tokenEstimated: true,
        tokenSource: 'ESTIMATED',
        judgeRefereeMetadata: {
          judgeDecision: 'APPROVE',
          criticModel: 'c',
          judgeModel: 'j',
          criticScore: 7,
          judgeConfidence: 0.8,
        },
      } as unknown as Partial<LlmResponse>),
      { userId: 'user-1', useMemory: false },
      [],
      { executionSuccess: false, finalStatus: 'failed', errorMessage: 'boom' },
    );

    expect(published()).toMatchObject({
      userId: 'user-1',
      useMemory: false,
      userContent: undefined,
      executionSuccess: false,
      finalStatus: 'failed',
      errorMessage: 'boom',
      routerModel: 'router-1',
      fastPathUsed: true,
      reRouted: true,
      originalProvider: 'GEMINI',
      originalModel: 'g',
      reRouteAttempts: 1,
      tokenContext: 'REGENERATE',
      tokenEstimated: true,
      tokenSource: 'ESTIMATED',
      judgeDecision: 'APPROVE',
      criticModel: 'c',
      judgeModel: 'j',
      criticScore: 7,
      judgeConfidence: 0.8,
    });
    expect(published()).not.toHaveProperty('originalScore');
  });

  it('message.completed under zero retention carries no text', () => {
    h.internals.publishMessageCompleted(
      routed({ zeroRetention: true } as Partial<MessageRoutedData>),
      assistant,
      answer(),
      null,
      messages,
    );

    expect(published()['zeroRetention']).toBe(true);
    expect(published()).not.toHaveProperty('content');
    expect(published()).not.toHaveProperty('userContent');
  });

  const feedbackFor = async (row: Row): Promise<Row> => {
    h.repository.findById.mockResolvedValue({ id: 'a1', threadId: 't1' });
    h.threads.findById.mockResolvedValue({ id: 't1', userId: 'user-1' });
    h.repository.updateFeedback.mockResolvedValue(row);
    await h.service.setFeedback('user-1', 'a1', 'UP');
    return published();
  };

  it('message.feedback_set reads what the answer stored', async () => {
    const event = await feedbackFor({
      id: 'a1',
      threadId: 't1',
      provider: 'OPENAI',
      model: 'gpt-4o',
      routingMode: 'AUTO',
      routerModel: 'router-1',
      metadata: {
        sourceMessageId: 'u1',
        judgeDecision: 'APPROVE',
        judgeConfidence: 0.8,
        routeRoadmap: { selectedExecutionPath: 'coding' },
      },
    });

    expect(event).toEqual({
      messageId: 'a1',
      threadId: 't1',
      feedback: 'UP',
      routingMessageId: 'u1',
      provider: 'OPENAI',
      model: 'gpt-4o',
      routingMode: 'AUTO',
      routerModel: 'router-1',
      judgeDecision: 'APPROVE',
      judgeConfidence: 0.8,
      detectedCategory: 'coding',
      timestamp: expect.any(String),
    });
  });

  it('message.feedback_set for a bare row', async () => {
    const event = await feedbackFor({
      id: 'a1',
      threadId: 't1',
      provider: null,
      model: null,
      routingMode: null,
      routerModel: null,
      metadata: 'not an object',
    });

    expect(event).toEqual({
      messageId: 'a1',
      threadId: 't1',
      feedback: 'UP',
      routingMessageId: undefined,
      provider: undefined,
      model: undefined,
      routingMode: undefined,
      routerModel: null,
      judgeDecision: undefined,
      judgeConfidence: undefined,
      detectedCategory: undefined,
      timestamp: expect.any(String),
    });
  });
});
