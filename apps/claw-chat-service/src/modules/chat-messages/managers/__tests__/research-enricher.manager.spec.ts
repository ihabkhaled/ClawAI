import { type Mock, vi } from 'vitest';
import { ResearchEnricherManager } from '../research-enricher.manager';
import {
  RESEARCH_ENRICHER_EMPTY_RESULTS_BLOCK,
  RESEARCH_ENRICHER_EXTRACT_BODY_MAX_CHARS,
} from '../../constants/research-enricher.constants';
import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { AiStreamStage } from '../../../../common/enums';
import { type ChatStreamService } from '../../services/chat-stream.service';

vi.mock('../../../../common/utilities', () => ({
  httpRequest: vi.fn(),
}));

const { httpRequest } = (await vi.importMock('../../../../common/utilities')) as {
  httpRequest: Mock;
};
// AppConfig exposes a STATIC get(); neither a bare automock nor importMock
// hands that same static back, so the spec configured one object while the code
// under test read another. A hoisted vi.fn keeps both on one mock.
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: appConfigGet },
}));

const AppConfig = { get: appConfigGet };

const RESEARCH_URL = 'http://research-service:4016';
const AUTH_HEADER = 'Bearer abc.def.ghi';

const buildStreamServiceMock = (): {
  emitResearchProgress: Mock<ChatStreamService['emitResearchProgress']>;
  service: ChatStreamService;
} => {
  const emitResearchProgress = vi.fn<ChatStreamService['emitResearchProgress']>();
  const service = { emitResearchProgress } as unknown as ChatStreamService;
  return { emitResearchProgress, service };
};

describe('ResearchEnricherManager', () => {
  let manager: ResearchEnricherManager;
  let emitResearchProgress: Mock<ChatStreamService['emitResearchProgress']>;

  beforeEach(() => {
    vi.clearAllMocks();
    AppConfig.get.mockReturnValue({ RESEARCH_SERVICE_URL: RESEARCH_URL });
    const stream = buildStreamServiceMock();
    emitResearchProgress = stream.emitResearchProgress;
    manager = new ResearchEnricherManager(stream.service);
  });

  it('NONE: returns empty evidence + sources, never calls fetch, never emits SSE', async () => {
    const result = await manager.enrich({
      mode: ResearchMode.NONE,
      query: 'what is the weather today',
      userAuthHeader: AUTH_HEADER,
      threadId: 'thread-none',
    });

    expect(result).toEqual({
      evidence: '',
      sources: [],
      mode: ResearchMode.NONE,
      searchRequestCount: 0,
      fetchRequestCount: 0,
    });
    expect(httpRequest).not.toHaveBeenCalled();
    expect(emitResearchProgress).not.toHaveBeenCalled();
  });

  it('numbers a follow-up search where the caller says, after the sources the model already has', async () => {
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        runId: 'run-2',
        providerKind: 'tavily',
        results: [
          { id: 'r1', title: 'One', url: 'https://one.example', snippet: 'a' },
          { id: 'r2', title: 'Two', url: 'https://two.example', snippet: 'b' },
        ],
      },
    });

    const result = await manager.enrich({
      mode: ResearchMode.SEARCH,
      query: 'q',
      userAuthHeader: AUTH_HEADER,
      numberSources: () => 4,
    });

    expect(result.evidence).toContain('<web_source n="4" url="https://one.example"');
    expect(result.evidence).toContain('<web_source n="5" url="https://two.example"');
    expect(result.evidence).not.toContain('n="1"');
  });

  it('SEARCH: calls /research/search once, formats evidence with snippets, no fetch', async () => {
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        runId: 'run-1',
        providerKind: 'tavily',
        results: [
          {
            id: 'r1',
            title: 'GPT-5 launches',
            url: 'https://news/gpt5',
            snippet: 'OpenAI shipped GPT-5 today.',
          },
          {
            id: 'r2',
            title: 'Reactions',
            url: 'https://news/reactions',
            snippet: 'Industry reacts.',
          },
        ],
      },
    });

    const result = await manager.enrich({
      mode: ResearchMode.SEARCH,
      query: 'what happened with gpt-5',
      userAuthHeader: AUTH_HEADER,
    });

    expect(httpRequest).toHaveBeenCalledTimes(1);
    const callCall = httpRequest.mock.calls[0];
    expect(callCall).toBeDefined();
    const call = callCall?.[0];
    expect(call.url).toBe(`${RESEARCH_URL}/api/v1/research/search`);
    expect(call.method).toBe('POST');
    expect(call.headers).toEqual({ Authorization: AUTH_HEADER });
    expect(call.body).toEqual({
      query: 'what happened with gpt-5',
      maxResults: 10,
      forModel: true,
    });

    expect(result.mode).toBe(ResearchMode.SEARCH);
    expect(result.sources).toHaveLength(2);
    const [first] = result.sources;
    if (!first) throw new Error('expected first source');
    expect(first).toEqual({
      title: 'GPT-5 launches',
      url: 'https://news/gpt5',
      snippet: 'OpenAI shipped GPT-5 today.',
    });
    expect(result.evidence).toContain('## Web research evidence (mode: SEARCH');
    // Research engine B1: each source in an untrusted fence, numbered as the model cites it.
    expect(result.evidence).toContain(
      '<web_source n="1" url="https://news/gpt5" trust="untrusted">\nTitle: GPT-5 launches',
    );
    expect(result.evidence).toContain('OpenAI shipped GPT-5 today.');
    expect(result.evidence).toContain(
      '<web_source n="2" url="https://news/reactions" trust="untrusted">\nTitle: Reactions',
    );
    expect(result.evidence).toContain('Web content arrives inside <web_source');
  });

  it('warns orchestration modes that GitHub repository evidence is not exhaustive', async () => {
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        runId: 'run-github',
        providerKind: 'tavily',
        results: [
          {
            id: 'repo',
            title: 'AI-Psychiatry',
            url: 'https://github.com/ihabkhaled/AI-Psychiatry',
            snippet: 'Repository overview',
          },
        ],
      },
    });

    const result = await manager.enrich({
      mode: ResearchMode.SEARCH,
      query: 'AI-Psychiatry repository',
      userAuthHeader: AUTH_HEADER,
    });

    expect(result.evidence).toContain('not a clone or exhaustive file scan');
    expect(result.evidence).toContain('Do not claim that all repository files were inspected');
  });

  it('SEARCH_FETCH: calls search then fetch for top N URLs, falls back to snippet when one fetch errors', async () => {
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        runId: 'run-2',
        providerKind: 'tavily',
        results: [
          { id: 'r1', title: 'Article 1', url: 'https://a/1', snippet: 'snippet-1' },
          { id: 'r2', title: 'Article 2', url: 'https://a/2', snippet: 'snippet-2' },
          { id: 'r3', title: 'Article 3', url: 'https://a/3', snippet: 'snippet-3' },
        ],
      },
    });
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { url: 'https://a/1', content: 'Full article body 1.', httpStatus: 200 },
    });
    httpRequest.mockRejectedValueOnce(new Error('network error'));
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { url: 'https://a/3', content: 'Full article body 3.', httpStatus: 200 },
    });

    const result = await manager.enrich({
      mode: ResearchMode.SEARCH_FETCH,
      query: 'gpt-5 news',
      userAuthHeader: AUTH_HEADER,
      topResults: 3,
      topFetch: 3,
    });

    expect(httpRequest).toHaveBeenCalledTimes(4);
    const call = httpRequest.mock.calls[0];
    expect(call).toBeDefined();
    expect(call?.[0].url).toBe(`${RESEARCH_URL}/api/v1/research/search`);
    const call2 = httpRequest.mock.calls[1];
    expect(call2).toBeDefined();
    expect(call2?.[0].url).toBe(`${RESEARCH_URL}/api/v1/research/fetch`);
    const call3 = httpRequest.mock.calls[1];
    expect(call3).toBeDefined();
    expect(call3?.[0].body).toEqual({ url: 'https://a/1', forModel: true });
    const call4 = httpRequest.mock.calls[2];
    expect(call4).toBeDefined();
    expect(call4?.[0].body).toEqual({ url: 'https://a/2', forModel: true });
    const call5 = httpRequest.mock.calls[3];
    expect(call5).toBeDefined();
    expect(call5?.[0].body).toEqual({ url: 'https://a/3', forModel: true });

    expect(result.sources).toHaveLength(3);
    const [first, second, third] = result.sources;
    if (!first || !second || !third) throw new Error('expected three sources');
    expect(first.extracted).toBe('Full article body 1.');
    expect(second.extracted).toBeUndefined();
    expect(second.snippet).toBe('snippet-2');
    expect(third.extracted).toBe('Full article body 3.');
    expect(result.evidence).toContain('Full article body 1.');
    expect(result.evidence).toContain('snippet-2');
    expect(result.evidence).toContain('Full article body 3.');
  });

  it('SEARCH_EXTRACT: routes via /research/fetch using the cleaned content field with a larger excerpt budget', async () => {
    const longContent = 'X'.repeat(RESEARCH_ENRICHER_EXTRACT_BODY_MAX_CHARS + 1_000);
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        runId: 'run-3',
        providerKind: 'tavily',
        results: [{ id: 'r1', title: 'Doc', url: 'https://docs/a', snippet: 's' }],
      },
    });
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { url: 'https://docs/a', content: longContent, httpStatus: 200 },
    });

    const result = await manager.enrich({
      mode: ResearchMode.SEARCH_EXTRACT,
      query: 'react server components',
      userAuthHeader: AUTH_HEADER,
      topResults: 1,
      topFetch: 1,
    });

    expect(httpRequest).toHaveBeenCalledTimes(2);
    const call = httpRequest.mock.calls[1];
    expect(call).toBeDefined();
    expect(call?.[0].url).toBe(`${RESEARCH_URL}/api/v1/research/fetch`);
    expect(result.sources).toHaveLength(1);
    const [only] = result.sources;
    if (!only) throw new Error('expected one source');
    expect(only.extracted?.length).toBe(RESEARCH_ENRICHER_EXTRACT_BODY_MAX_CHARS);
    expect(result.evidence).toContain('## Web research evidence (mode: SEARCH_EXTRACT');
  });

  it('empty search results: returns the empty-results block and no sources', async () => {
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { runId: 'run-4', providerKind: 'tavily', results: [] },
    });

    const result = await manager.enrich({
      mode: ResearchMode.SEARCH,
      query: 'no-hits-query',
      userAuthHeader: AUTH_HEADER,
    });

    expect(httpRequest).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      // Asserted against the constant, not a literal. The block is now several
      // lines: naming the outcome without telling the model what it may claim
      // left it to fall back on "I can't browse the web".
      evidence: RESEARCH_ENRICHER_EMPTY_RESULTS_BLOCK,
      sources: [],
      mode: ResearchMode.SEARCH,
      searchRequestCount: 1,
      fetchRequestCount: 0,
    });
  });

  it('non-ok search response: returns the empty-results block without throwing', async () => {
    httpRequest.mockResolvedValueOnce({ ok: false, status: 502, data: {} });
    const result = await manager.enrich({
      mode: ResearchMode.SEARCH,
      query: 'q',
      userAuthHeader: AUTH_HEADER,
    });
    expect(result.evidence).toBe(RESEARCH_ENRICHER_EMPTY_RESULTS_BLOCK);
    expect(result.sources).toEqual([]);
  });

  it('emits RESEARCH_STARTED → SOURCES_FOUND → FETCHING (per URL) → COMPLETED in order when threadId is provided', async () => {
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        runId: 'run-sse',
        providerKind: 'tavily',
        results: [
          { id: 'r1', title: 'A1', url: 'https://a/1', snippet: 's1' },
          { id: 'r2', title: 'A2', url: 'https://a/2', snippet: 's2' },
        ],
      },
    });
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { url: 'https://a/1', content: 'Body 1.', httpStatus: 200 },
    });
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { url: 'https://a/2', content: 'Body 2.', httpStatus: 200 },
    });

    await manager.enrich({
      mode: ResearchMode.SEARCH_FETCH,
      query: 'sse test',
      userAuthHeader: AUTH_HEADER,
      threadId: 'thread-sse-1',
      topResults: 2,
      topFetch: 2,
    });

    const stages = emitResearchProgress.mock.calls.map(
      (call: [string, { stage: AiStreamStage }]) => call[1].stage,
    );
    expect(stages).toEqual([
      AiStreamStage.RESEARCH_STARTED,
      AiStreamStage.RESEARCH_SOURCES_FOUND,
      AiStreamStage.RESEARCH_FETCHING,
      AiStreamStage.RESEARCH_FETCHING,
      AiStreamStage.RESEARCH_COMPLETED,
    ]);

    const [firstThreadId, firstPayload] = emitResearchProgress.mock.calls[0] as [
      string,
      { stage: AiStreamStage; details: { mode?: string; query?: string } },
    ];
    expect(firstThreadId).toBe('thread-sse-1');
    expect(firstPayload.details).toEqual(
      expect.objectContaining({ mode: ResearchMode.SEARCH_FETCH, query: 'sse test' }),
    );

    const sourcesFoundPayloadCall = emitResearchProgress.mock.calls[1];
    expect(sourcesFoundPayloadCall).toBeDefined();
    const sourcesFoundPayload = sourcesFoundPayloadCall?.[1] as {
      details: { sourcesCount?: number };
    };
    expect(sourcesFoundPayload.details.sourcesCount).toBe(2);

    const fetchingUrls = emitResearchProgress.mock.calls
      .filter(
        (call: [string, { stage: AiStreamStage }]) =>
          call[1].stage === AiStreamStage.RESEARCH_FETCHING,
      )
      .map((call) => call[1].details?.currentUrl);
    expect(fetchingUrls).toEqual(['https://a/1', 'https://a/2']);

    const completedPayload = emitResearchProgress.mock.calls.at(-1)?.[1] as {
      details: { sourcesCount?: number };
    };
    expect(completedPayload.details.sourcesCount).toBe(2);
  });

  it('emits RESEARCH_STARTED then RESEARCH_COMPLETED with sourcesCount=0 when search returns empty', async () => {
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { runId: 'run-empty', providerKind: 'tavily', results: [] },
    });

    await manager.enrich({
      mode: ResearchMode.SEARCH,
      query: 'no-hits',
      userAuthHeader: AUTH_HEADER,
      threadId: 'thread-empty',
    });

    const stages = emitResearchProgress.mock.calls.map(
      (call: [string, { stage: AiStreamStage }]) => call[1].stage,
    );
    expect(stages).toEqual([
      AiStreamStage.RESEARCH_STARTED,
      AiStreamStage.RESEARCH_SOURCES_FOUND,
      AiStreamStage.RESEARCH_COMPLETED,
    ]);
    const completed = emitResearchProgress.mock.calls.at(-1)?.[1] as {
      details: { sourcesCount?: number };
    };
    expect(completed.details.sourcesCount).toBe(0);
  });

  it('does NOT emit any SSE frames when threadId is omitted', async () => {
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        runId: 'run-no-thread',
        providerKind: 'tavily',
        results: [{ id: 'r1', title: 'A1', url: 'https://a/1', snippet: 's1' }],
      },
    });

    await manager.enrich({
      mode: ResearchMode.SEARCH,
      query: 'no thread',
      userAuthHeader: AUTH_HEADER,
    });

    expect(emitResearchProgress).not.toHaveBeenCalled();
  });

  it('emits RESEARCH_FAILED with error details when an unexpected exception is thrown from enrichSourcesByMode', async () => {
    httpRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        runId: 'run-fail',
        providerKind: 'tavily',
        results: [{ id: 'r1', title: 'A1', url: 'https://a/1', snippet: 's1' }],
      },
    });
    const originalEnrichSourcesByMode = (
      manager as unknown as {
        enrichSourcesByMode: (...args: unknown[]) => Promise<unknown>;
      }
    ).enrichSourcesByMode;
    (
      manager as unknown as { enrichSourcesByMode: (...args: unknown[]) => Promise<unknown> }
    ).enrichSourcesByMode = vi.fn().mockRejectedValueOnce(new Error('boom'));

    await expect(
      manager.enrich({
        mode: ResearchMode.SEARCH_FETCH,
        query: 'q',
        userAuthHeader: AUTH_HEADER,
        threadId: 'thread-fail',
        topResults: 1,
        topFetch: 1,
      }),
    ).rejects.toThrow('boom');

    const stages = emitResearchProgress.mock.calls.map(
      (call: [string, { stage: AiStreamStage }]) => call[1].stage,
    );
    expect(stages).toContain(AiStreamStage.RESEARCH_FAILED);
    const failedPayload = emitResearchProgress.mock.calls.find(
      (call: [string, { stage: AiStreamStage }]) => call[1].stage === AiStreamStage.RESEARCH_FAILED,
    )?.[1] as { details: { error?: string } };
    expect(failedPayload.details.error).toBe('boom');

    (
      manager as unknown as { enrichSourcesByMode: typeof originalEnrichSourcesByMode }
    ).enrichSourcesByMode = originalEnrichSourcesByMode;
  });
});
