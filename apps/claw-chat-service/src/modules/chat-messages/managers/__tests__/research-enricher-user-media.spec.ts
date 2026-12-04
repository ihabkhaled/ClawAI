// Compare and the labs hear a recording the user linked, as normal chat does (ADR-251, ADR-271).
import { type Mock, vi } from 'vitest';

import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { ResearchWorkflow } from '../../../../common/enums/research-workflow.enum';
import { type ChatStreamService } from '../../services/chat-stream.service';
import { ResearchEnricherManager } from '../research-enricher.manager';

vi.mock('../../utilities/research-gateway.utility', () => ({
  describeGatewayProviders: vi.fn(() => []),
  gatewayFetchPages: vi.fn(async () => []),
  gatewayRun: vi.fn(),
  gatewaySearch: vi.fn(),
}));
vi.mock('../../../../common/utilities/jwt.utility', () => ({
  verifyAccessToken: vi.fn(() => ({ sub: 'user-1' })),
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ JWT_SECRET: 'unit-test-signing-value' }) },
}));

const gateway = (await vi.importMock('../../utilities/research-gateway.utility')) as {
  gatewayRun: Mock;
  gatewaySearch: Mock;
};

const RECORDING = 'https://cdn.example.test/talk.mp3';

describe('ResearchEnricherManager and linked recordings', () => {
  const manager = new ResearchEnricherManager({
    emitResearchProgress: vi.fn(),
  } as unknown as ChatStreamService);

  beforeEach(() => {
    vi.clearAllMocks();
    gateway.gatewaySearch.mockResolvedValue({
      ok: true,
      entries: [],
      providers: [],
      requestCount: 1,
    });
    gateway.gatewayRun.mockResolvedValue({
      id: 'run-1',
      bundle: { items: [{ title: 'Talk', url: RECORDING, snippet: '[0:01] hello' }] },
    });
  });

  it('names only the typed recording to research-service and keeps its transcript', async () => {
    const result = await manager.enrichForOrchestration({
      threadId: 'thread-1',
      mode: ResearchMode.SEARCH,
      query: `what is said in ${RECORDING} ?`,
      userToken: 'a.b.c',
    });

    expect(gateway.gatewayRun).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        workflow: ResearchWorkflow.SITE_CRAWL,
        intent: RECORDING,
        userMediaUrls: [RECORDING],
      }),
    );
    expect(result.systemPrompt).toContain('[0:01] hello');
    expect(result.transcript?.sources.map((source) => source.url)).toEqual([RECORDING]);
  });

  it('never asks for a recording named by a query the user did not type', async () => {
    await manager.enrich({
      mode: ResearchMode.SEARCH,
      query: `transcribe ${RECORDING}`,
      userAuthHeader: 'Bearer a.b.c',
    });

    expect(gateway.gatewayRun).not.toHaveBeenCalled();
  });

  it('answers without it when research-service gives nothing', async () => {
    gateway.gatewayRun.mockResolvedValue(null);

    const result = await manager.enrich({
      mode: ResearchMode.SEARCH,
      query: RECORDING,
      userAuthHeader: 'Bearer a.b.c',
      userId: 'user-1',
    });

    expect(result.sources).toEqual([]);
  });

  it('never treats a link in model-written text as one the user typed', async () => {
    await manager.enrichForOrchestration({
      threadId: 'thread-1',
      mode: ResearchMode.SEARCH,
      query: `The model wrote ${RECORDING}`,
      userToken: 'a.b.c',
      modelWrittenQuery: true,
    });

    expect(gateway.gatewayRun).not.toHaveBeenCalled();
  });
});
