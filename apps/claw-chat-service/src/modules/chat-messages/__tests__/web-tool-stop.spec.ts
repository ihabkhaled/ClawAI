import { type Mock, vi } from 'vitest';
import type { Logger } from '@nestjs/common';

import { OllamaToolCallManager } from '../managers/ollama-tool-call.manager';
import {
  executeOllamaCloudToolCall,
  executeResearchWebFetch,
  executeResearchWebSearch,
} from '../utilities/ollama-cloud-tool-runner.utility';
import { gatewaySearchForUser } from '../utilities/research-gateway.utility';
import { buildResearchAddressIndex } from '../utilities/research-url-provenance.utility';
import type * as GatewayModule from '../utilities/research-gateway.utility';
import type { ResearchGatewaySearchOutcome } from '../types/research-gateway.types';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { AssembledContext } from '../types/context.types';

// 2026-12-12: a Stop while the model's web tool runs. The hosted search and fetch used to ignore it in three places:
// the research-service search and fetch ran on to their own timeout (research-service bills each provider call), a
// usage unit was recorded for a request that never left, and a call still queued behind the parallel limit started
// after the Stop. Every web tool call of a loop is ended by the turn's Stop, and one the Stop beat to the network is
// neither sent nor counted.

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ RESEARCH_SERVICE_URL: 'http://research.test' }) },
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  fetchPageViaResearch: vi.fn(),
}));
vi.mock('../utilities/research-gateway.utility', async (importOriginal) => ({
  ...(await importOriginal<typeof GatewayModule>()),
  gatewaySearchForUser: vi.fn(),
}));

const { httpRequest, fetchPageViaResearch } = (await vi.importMock(
  '../../../common/utilities',
)) as {
  httpRequest: Mock;
  fetchPageViaResearch: Mock;
};
const gateway = vi.mocked(gatewaySearchForUser);

const search = (query = 'wal') => ({ function: { name: 'web_search', arguments: { query } } });
const fetchCall = { function: { name: 'web_fetch', arguments: { url: 'https://example.com/' } } };
const hostedBase = { baseUrl: 'https://ollama.com/api', apiKey: 'k', timeoutMs: 1000 };

const outcome = (): ResearchGatewaySearchOutcome => ({
  ok: true,
  entries: [{ url: 'https://a.test', title: 'A', snippet: 'about a' }],
  requestCount: 1,
  providers: [{ name: 'Brave', ok: true }],
  warnings: [],
});

const stopped = (): AbortSignal => AbortSignal.abort();

beforeEach(() => {
  vi.clearAllMocks();
  gateway.mockResolvedValue(outcome());
});

describe('a hosted web call that the Stop beat to the network', () => {
  it('is not sent and counts no usage (the hosted tool call)', async () => {
    const onDispatch = vi.fn(async () => {});

    await expect(
      executeOllamaCloudToolCall(search(), { ...hostedBase, onDispatch, signal: stopped() }),
    ).rejects.toMatchObject({ code: 'OLLAMA_TOOL_CALL_FAILED' });

    expect(onDispatch).not.toHaveBeenCalled();
    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('is not searched, sent or counted (the platform search)', async () => {
    const onDispatch = vi.fn(async () => {});

    await expect(
      executeResearchWebSearch(search(), {
        userId: 'u1',
        onDispatch,
        hosted: { ...hostedBase, signal: stopped() },
      }),
    ).rejects.toMatchObject({ code: 'OLLAMA_TOOL_CALL_FAILED' });

    expect(gateway).not.toHaveBeenCalled();
    expect(onDispatch).not.toHaveBeenCalled();
    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('is not read or counted (the platform fetch)', async () => {
    const onDispatch = vi.fn(async () => {});

    await expect(
      executeResearchWebFetch(fetchCall, {
        researchServiceUrl: 'http://research.test',
        userId: 'u1',
        onDispatch,
        signal: stopped(),
      }),
    ).rejects.toMatchObject({ code: 'OLLAMA_TOOL_CALL_FAILED' });

    expect(fetchPageViaResearch).not.toHaveBeenCalled();
    expect(onDispatch).not.toHaveBeenCalled();
  });
});

describe('a Stop while the web call is in flight', () => {
  it('reaches the research-service search, and its answer is thrown away', async () => {
    const stop = new AbortController();
    gateway.mockImplementation(async () => {
      stop.abort();
      return outcome();
    });

    await expect(
      executeResearchWebSearch(search(), {
        userId: 'u1',
        hosted: { ...hostedBase, signal: stop.signal },
      }),
    ).rejects.toMatchObject({ code: 'OLLAMA_TOOL_CALL_FAILED' });

    expect(gateway).toHaveBeenCalledWith(expect.objectContaining({ signal: stop.signal }));
    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('reaches the research-service fetch, and the page it read is thrown away', async () => {
    const stop = new AbortController();
    fetchPageViaResearch.mockImplementation(async () => {
      stop.abort();
      return {
        ok: true,
        view: { url: 'https://example.com/', title: 'E', content: 'Body', links: [] },
      };
    });

    await expect(
      executeResearchWebFetch(fetchCall, {
        researchServiceUrl: 'http://research.test',
        userId: 'u1',
        signal: stop.signal,
      }),
    ).rejects.toMatchObject({ code: 'OLLAMA_TOOL_CALL_FAILED' });

    expect(fetchPageViaResearch).toHaveBeenCalledWith(
      'http://research.test',
      expect.objectContaining({ signal: stop.signal }),
    );
  });
});

describe('a web call nobody stops', () => {
  it('searches, fetches and counts as before', async () => {
    const live = new AbortController();
    const onDispatch = vi.fn(async () => {});
    fetchPageViaResearch.mockResolvedValue({
      ok: true,
      view: { url: 'https://example.com/', title: 'E', content: 'Body text', links: [] },
    });

    const searched = await executeResearchWebSearch(search(), {
      userId: 'u1',
      hosted: { ...hostedBase, signal: live.signal },
    });
    const fetched = await executeResearchWebFetch(fetchCall, {
      researchServiceUrl: 'http://research.test',
      userId: 'u1',
      onDispatch,
      signal: live.signal,
    });

    expect(searched).toContain('https://a.test');
    expect(fetched).toContain('Body text');
    expect(onDispatch).toHaveBeenCalledTimes(1);
  });

  it('hosted fallback still sends its request and counts it once', async () => {
    const onDispatch = vi.fn(async () => {});
    gateway.mockResolvedValue({ ...outcome(), ok: false, entries: [] });
    httpRequest.mockResolvedValue({ ok: true, status: 200, data: { results: [] } });

    await executeResearchWebSearch(search(), {
      userId: 'u1',
      onDispatch,
      hosted: hostedBase,
    });

    expect(httpRequest).toHaveBeenCalledTimes(1);
    expect(onDispatch).toHaveBeenCalledTimes(1);
  });
});

describe('the tool calls of one model turn after a Stop', () => {
  const makeManager = (): OllamaToolCallManager =>
    new OllamaToolCallManager(
      { warn: vi.fn(), log: vi.fn(), error: vi.fn() } as unknown as Logger,
      {
        hasResearchAccess: vi.fn(async () => true),
        recordFeatureUsage: vi.fn(async () => {}),
      } as unknown as AccessControlService,
      { emitProgressStage: vi.fn() } as unknown as ChatStreamService,
    );

  const pages = Array.from({ length: 8 }, (_, index) => `https://example.com/${String(index)}`);
  const turn = (stop: AbortSignal | undefined): Promise<unknown[]> =>
    makeManager().executeToolCalls({
      toolCalls: pages.map((url, index) => ({
        id: `call-${String(index)}`,
        function: { name: 'web_fetch', arguments: { url } },
      })),
      baseUrl: 'https://ollama.com/api',
      apiKey: 'k',
      timeoutMs: 1000,
      streamThreadId: undefined,
      provider: 'OLLAMA',
      model: 'glm-5.3',
      iteration: 1,
      userId: 'u1',
      usageRunId: 'run-1',
      // The user typed every address, so each may be fetched.
      provenAddresses: buildResearchAddressIndex({ typedTexts: [pages.join(' ')], readUrls: [] }),
      webGate: {
        budget: { searches: 0, fetches: 0 },
        limits: { searches: 4, fetches: 8 },
        context: { threadMessages: [] } as unknown as AssembledContext,
        toolSources: [],
      },
      stopSignal: stop,
    });

  it('starts no call that was still queued when Stop arrived', async () => {
    const stop = new AbortController();
    fetchPageViaResearch.mockImplementation(async () => {
      stop.abort();
      return { ok: true, view: { url: pages[0], title: 'E', content: 'Body text', links: [] } };
    });

    const results = (await turn(stop.signal)) as Array<{ result: string }>;

    // Four ran in parallel before the Stop; the other four were refused before they could read a page.
    expect(fetchPageViaResearch).toHaveBeenCalledTimes(4);
    expect(results).toHaveLength(8);
    expect(results.every((entry) => entry.result.includes('stopped'))).toBe(true);
  });

  it('runs every call when nobody stops the turn', async () => {
    const live = new AbortController();
    fetchPageViaResearch.mockResolvedValue({
      ok: true,
      view: { url: pages[0], title: 'E', content: 'Body text', links: [] },
    });

    const results = (await turn(live.signal)) as Array<{ result: string }>;

    expect(fetchPageViaResearch).toHaveBeenCalledTimes(8);
    expect(results.every((entry) => entry.result.includes('Body text'))).toBe(true);
  });
});
