import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CachedSettingsReader } from '@claw/shared-settings';

import { AppConfig } from '../../../../app/config/app.config';
import { NarrationKind } from '../../../../common/enums/narration-kind.enum';
import { PlannedResearchAction } from '../../../../common/enums/planned-research-action.enum';
import { ResearchWorkflow } from '../../../../common/enums/research-workflow.enum';
import { runResearch } from '../../../../common/utilities';
import type * as CommonUtilities from '../../../../common/utilities';
import { chatSettingsRegistry } from '../../../tunable-settings/settings/chat.settings';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { ResearchOrchestratorManager } from '../research-orchestrator.manager';

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<typeof CommonUtilities>()),
  runResearch: vi.fn(),
}));

const mockedRunResearch = vi.mocked(runResearch);

const runWith = (workflow: string, urls: string[]): unknown => ({
  id: `run-${workflow}`,
  workflow,
  bundle: {
    items: urls.map((url) => ({ id: url, title: url, url, snippet: 'page text', confidence: 0.9 })),
    warnings: [],
    toolsUsed: [workflow],
    helperModels: [],
    providerSelection: { providerId: null },
  },
});

describe('ResearchOrchestratorManager', () => {
  let plan: ReturnType<typeof vi.fn>;
  let followUpAfterCrawl: ReturnType<typeof vi.fn>;
  let append: ReturnType<typeof vi.fn>;
  let manager: ResearchOrchestratorManager;
  const input = {
    userId: 'u1',
    userToken: 't',
    threadId: 'th1',
    intent: 'what does example.com sell',
  };

  const kinds = (): string[] => append.mock.calls.map((call) => (call[1] as { kind: string }).kind);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      RESEARCH_SERVICE_URL: 'http://research.test',
    } as unknown as ReturnType<typeof AppConfig.get>);
    plan = vi.fn();
    followUpAfterCrawl = vi.fn();
    append = vi.fn().mockResolvedValue(undefined);
    manager = new ResearchOrchestratorManager(
      { plan, followUpAfterCrawl } as never,
      { append } as never,
    );
  });

  it('answers directly without touching the web, narrating only the decision', async () => {
    plan.mockResolvedValue({
      action: PlannedResearchAction.ANSWER,
      urls: [],
      query: null,
      maxPages: 1,
      narration: 'No web needed.',
      thinking: '',
      decidedBy: 'm1',
      subQuestions: [],
      languages: [],
      depth: 1,
    });

    await expect(manager.run(input)).resolves.toBeNull();
    expect(mockedRunResearch).not.toHaveBeenCalled();
    expect(kinds()).toEqual([NarrationKind.PLANNED]);
  });

  it('only opens the links of a message about a connected app: no planner, no search', async () => {
    mockedRunResearch.mockResolvedValue(
      runWith('SITE_CRAWL', ['https://example.com/spec']) as never,
    );

    await manager.run({
      ...input,
      intent: 'Use Jira: does SCRUM-4 match https://example.com/spec ?',
      linksOnly: true,
    });

    expect(plan).not.toHaveBeenCalled();
    expect(followUpAfterCrawl).not.toHaveBeenCalled();
    expect(mockedRunResearch).toHaveBeenCalledTimes(1);
    expect(mockedRunResearch.mock.calls[0]?.[1]).toMatchObject({
      workflow: ResearchWorkflow.SITE_CRAWL,
      intent: 'https://example.com/spec',
      maxPages: 1,
    });
  });

  it('says the information is missing before a search the planner did not expect', async () => {
    plan.mockResolvedValue({
      action: PlannedResearchAction.SEARCH,
      urls: [],
      query: 'is the account suspended',
      maxPages: 1,
      narration: '',
      thinking: '',
      saysInfoIsMissing: true,
      decidedBy: 'council 3/4 of 4',
      subQuestions: [],
      languages: [],
      depth: 1,
    });
    mockedRunResearch.mockResolvedValue(runWith('SEARCH', []) as never);

    await manager.run(input);

    expect(kinds()[0]).toBe(NarrationKind.INFO_MISSING);
    expect(kinds()).not.toContain(NarrationKind.PLANNED);
  });

  it('crawls the named site with the page budget the planner chose', async () => {
    plan.mockResolvedValue({
      action: PlannedResearchAction.CRAWL,
      urls: ['https://example.com/'],
      query: null,
      maxPages: 14,
      narration: 'Reading it.',
      thinking: '',
      decidedBy: 'm1',
      subQuestions: [],
      languages: [],
      depth: 1,
    });
    mockedRunResearch.mockResolvedValue(runWith('SITE_CRAWL', ['https://example.com/']) as never);

    await manager.run(input);

    expect(mockedRunResearch).toHaveBeenCalledWith(
      'http://research.test',
      expect.objectContaining({
        workflow: ResearchWorkflow.SITE_CRAWL,
        maxPages: 14,
        correlationId: 'th1',
      }),
    );
    expect(kinds()).toEqual([
      NarrationKind.PLANNED,
      NarrationKind.CRAWL_STARTED,
      NarrationKind.CRAWL_DONE,
    ]);
  });

  // Rule 50 §12: what the earlier turns prove must reach the planner, or their links are dropped as invented.
  it('hands the planner the addresses the earlier turns prove, and asks it about this platform', async () => {
    plan.mockResolvedValue({
      action: PlannedResearchAction.ANSWER,
      urls: [],
      query: null,
      maxPages: 1,
      narration: '',
      thinking: '',
      decidedBy: 'm1',
      subQuestions: [],
      languages: [],
      depth: 0,
    });
    const knownAddresses = { typedTexts: ['see example.com'], readUrls: ['https://a.test/'] };

    await manager.run({ ...input, conversation: 'User: see example.com', knownAddresses });

    expect(plan).toHaveBeenCalledWith(input.intent, '', 'User: see example.com', knownAddresses);

    const confirmsPlatformQuestion = vi.fn().mockResolvedValue(false);
    const other = new ResearchOrchestratorManager(
      { confirmsPlatformQuestion } as never,
      { append } as never,
    );
    await expect(other.confirmsPlatformQuestion('translate: where are we?')).resolves.toBe(false);
    expect(confirmsPlatformQuestion).toHaveBeenCalledWith('translate: where are we?');
  });

  // The whole point of the loop: after reading the site, go BACK to the AI,
  // and search only if the pages did not answer the question.
  it('crawls, goes back to the AI, then searches only because it asked to', async () => {
    plan.mockResolvedValue({
      action: PlannedResearchAction.CRAWL_THEN_SEARCH,
      urls: ['https://example.com/'],
      query: 'example competitors',
      maxPages: 8,
      narration: 'Site first.',
      thinking: 'They want the company explained, so the site comes first.',
      decidedBy: 'm1',
      subQuestions: [],
      languages: [],
      depth: 1,
    });
    followUpAfterCrawl.mockResolvedValue({
      needsSearch: true,
      query: 'example vs rivals',
      narration: 'Checking rivals.',
      thinking: 'The pages cover the product but not its rivals.',
    });
    mockedRunResearch
      .mockResolvedValueOnce(runWith('SITE_CRAWL', ['https://example.com/']) as never)
      .mockResolvedValueOnce(runWith('SEARCH_THEN_FETCH', ['https://rival.com/']) as never);

    const result = (await manager.run(input)) as { bundle: { items: Array<{ url: string }> } };

    expect(mockedRunResearch).toHaveBeenLastCalledWith(
      'http://research.test',
      expect.objectContaining({
        workflow: ResearchWorkflow.SEARCH_THEN_FETCH,
        searchQuery: 'example vs rivals',
      }),
    );
    // Crawl evidence first: the page the user named outranks anything found.
    expect(result.bundle.items.map((item) => item.url)).toEqual([
      'https://example.com/',
      'https://rival.com/',
    ]);
    // The AI's own thinking is part of the stored log, not only the steps.
    expect(kinds()).toEqual([
      NarrationKind.AI_THOUGHT,
      NarrationKind.PLANNED,
      NarrationKind.CRAWL_STARTED,
      NarrationKind.CRAWL_DONE,
      NarrationKind.BACK_TO_AI,
      NarrationKind.AI_THOUGHT,
      NarrationKind.REPLANNED,
      NarrationKind.SEARCH_STARTED,
      NarrationKind.SEARCH_DONE,
    ]);
  });

  it('skips the search when the site already answered', async () => {
    plan.mockResolvedValue({
      action: PlannedResearchAction.CRAWL_THEN_SEARCH,
      urls: ['https://example.com/'],
      query: 'x',
      maxPages: 8,
      narration: '',
      thinking: '',
      decidedBy: 'm1',
      subQuestions: [],
      languages: [],
      depth: 1,
    });
    followUpAfterCrawl.mockResolvedValue({
      needsSearch: false,
      query: null,
      narration: '',
      thinking: '',
    });
    mockedRunResearch.mockResolvedValue(runWith('SITE_CRAWL', ['https://example.com/']) as never);

    await manager.run(input);

    expect(mockedRunResearch).toHaveBeenCalledTimes(1);
  });

  // Rule 41: a failed web step is said out loud, never silent.
  it('narrates a failed step instead of going quiet', async () => {
    plan.mockResolvedValue({
      action: PlannedResearchAction.SEARCH,
      urls: [],
      query: 'q',
      maxPages: 1,
      narration: '',
      thinking: '',
      decidedBy: 'm1',
      subQuestions: [],
      languages: [],
      depth: 1,
    });
    mockedRunResearch.mockResolvedValue(null);

    await expect(manager.run(input)).resolves.toBeNull();
    expect(kinds()).toContain(NarrationKind.RESEARCH_FAILED);
  });

  it('self-crawl skips the planner and crawls the configured site', async () => {
    mockedRunResearch.mockResolvedValue(runWith('SITE_CRAWL', ['https://claw.test/']) as never);

    const run = await manager.run({
      ...input,
      intent: 'what is this webapp',
      selfSiteUrl: 'https://claw.test',
    });

    expect(plan).not.toHaveBeenCalled();
    expect(mockedRunResearch).toHaveBeenCalledWith(
      'http://research.test',
      expect.objectContaining({ workflow: ResearchWorkflow.SITE_CRAWL }),
    );
    expect(String(mockedRunResearch.mock.calls[0]?.[1].intent)).toContain('https://claw.test');
    expect(run).not.toBeNull();
    expect(kinds()).toEqual([
      NarrationKind.PLANNED,
      NarrationKind.CRAWL_STARTED,
      NarrationKind.CRAWL_DONE,
    ]);
  });

  describe('the page count of a self-crawl (chat.researchPlannerMaxPages)', () => {
    const selfCrawlInput = {
      ...input,
      intent: 'what is this webapp',
      selfSiteUrl: 'https://claw.test',
    };

    it('keeps the old 12 pages by default', async () => {
      mockedRunResearch.mockResolvedValue(runWith('SITE_CRAWL', ['https://claw.test/']) as never);
      await manager.run(selfCrawlInput);
      expect(mockedRunResearch.mock.calls[0]?.[1].maxPages).toBe(12);
    });

    it('reads the stored number at the moment of the crawl', async () => {
      mockedRunResearch.mockResolvedValue(runWith('SITE_CRAWL', ['https://claw.test/']) as never);
      const settings = await createLoadedSettingsReader(async () => [
        storedRow(chatSettingsRegistry.settings.researchPlannerMaxPages.key, '30'),
      ]);
      const stored = new ResearchOrchestratorManager(
        { plan, followUpAfterCrawl } as never,
        { append } as never,
        undefined,
        settings,
      );
      await stored.run(selfCrawlInput);
      expect(mockedRunResearch.mock.calls[0]?.[1].maxPages).toBe(30);
    });

    it('an unreadable registry gives the default and never throws', async () => {
      mockedRunResearch.mockResolvedValue(runWith('SITE_CRAWL', ['https://claw.test/']) as never);
      const unreadable = {
        get: () => {
          throw new Error('registry down');
        },
      } as unknown as CachedSettingsReader;
      const guarded = new ResearchOrchestratorManager(
        { plan, followUpAfterCrawl } as never,
        { append } as never,
        undefined,
        unreadable,
      );
      await expect(guarded.run(selfCrawlInput)).resolves.not.toBeNull();
      expect(mockedRunResearch.mock.calls[0]?.[1].maxPages).toBe(12);
    });
  });

  it('passes the planner render hint to research-service, and omits it when unset', async () => {
    plan.mockResolvedValue({
      action: PlannedResearchAction.CRAWL,
      urls: ['https://app.example.com/'],
      query: null,
      maxPages: 3,
      render: 'js',
      narration: '',
      thinking: '',
      decidedBy: 'm1',
      subQuestions: [],
      languages: [],
      depth: 1,
    });
    mockedRunResearch.mockResolvedValue(
      runWith('SITE_CRAWL', ['https://app.example.com/']) as never,
    );
    await manager.run(input);
    expect(mockedRunResearch).toHaveBeenLastCalledWith(
      'http://research.test',
      expect.objectContaining({ render: 'js' }),
    );

    plan.mockResolvedValue({
      action: PlannedResearchAction.CRAWL,
      urls: ['https://app.example.com/'],
      query: null,
      maxPages: 3,
      narration: '',
      thinking: '',
      decidedBy: 'm1',
      subQuestions: [],
      languages: [],
      depth: 1,
    });
    await manager.run(input);
    expect(mockedRunResearch.mock.calls.at(-1)?.[1]).not.toHaveProperty('render');
  });

  it('narrates how an escalated page was read, before the done line', async () => {
    const run = runWith('SITE_CRAWL', ['https://example.com/']) as {
      bundle: { items: Array<Record<string, unknown>> };
    };
    run.bundle.items[0] = {
      ...run.bundle.items[0],
      fetch: {
        strategy: 'CRAWL4AI',
        attempts: [
          { kind: 'HTTP_PLAIN', outcome: 'BLOCKED' },
          { kind: 'CRAWL4AI', outcome: 'SUCCESS' },
        ],
      },
    };
    mockedRunResearch.mockResolvedValue(run as never);

    await manager.run({ ...input, intent: 'crawl yourself', selfSiteUrl: 'https://example.com' });

    expect(kinds()).toEqual([
      NarrationKind.PLANNED,
      NarrationKind.CRAWL_STARTED,
      NarrationKind.PAGE_READ,
      NarrationKind.CRAWL_DONE,
    ]);
    expect(append).toHaveBeenCalledWith('th1', {
      kind: NarrationKind.PAGE_READ,
      params: { host: 'example.com', strategy: 'CRAWL4AI', blocked: 'HTTP_PLAIN' },
    });
  });

  it('a crawl that read nothing (robots Disallow) is RESEARCH_FAILED and returns no evidence', async () => {
    mockedRunResearch.mockResolvedValue(runWith('SITE_CRAWL', []) as never);

    await expect(
      manager.run({ ...input, intent: 'crawl yourself', selfSiteUrl: 'https://claw.test' }),
    ).resolves.toBeNull();
    expect(kinds()).toContain(NarrationKind.RESEARCH_FAILED);
    expect(kinds()).not.toContain(NarrationKind.CRAWL_DONE);
  });

  describe('which providers searched (ADR-212)', () => {
    const searchPlan = {
      action: PlannedResearchAction.SEARCH,
      urls: [],
      query: 'cats',
      maxPages: 1,
      narration: 'Searching.',
      thinking: '',
      decidedBy: 'm1',
      subQuestions: [],
      languages: [],
      depth: 1,
    };
    const searchDoneParams = (): Record<string, unknown> | undefined =>
      append.mock.calls
        .map((call) => call[1] as { kind: string; params?: Record<string, unknown> })
        .find((entry) => entry.kind === NarrationKind.SEARCH_DONE)?.params;

    it('names the providers research-service reports in providers[]', async () => {
      plan.mockResolvedValue(searchPlan);
      const run = runWith('SEARCH_THEN_FETCH', ['https://a.test']) as {
        bundle: Record<string, unknown>;
      };
      run.bundle.providers = [
        { name: 'Brave', status: 'OK' },
        { name: 'Exa', status: 'TIMEOUT' },
      ];
      mockedRunResearch.mockResolvedValue(run as never);
      await manager.run(input);
      expect(searchDoneParams()).toMatchObject({ providers: 'Brave, Exa', providerCount: 2 });
    });

    it('falls back to the attempted providers of the old shape', async () => {
      plan.mockResolvedValue(searchPlan);
      const run = runWith('SEARCH_THEN_FETCH', ['https://a.test']) as {
        bundle: { providerSelection: Record<string, unknown> };
      };
      run.bundle.providerSelection.attemptedProviders = ['Ollama'];
      mockedRunResearch.mockResolvedValue(run as never);
      await manager.run(input);
      expect(searchDoneParams()).toMatchObject({ providers: 'Ollama', providerCount: 1 });
    });

    it('adds no provider params when research-service reports none', async () => {
      plan.mockResolvedValue(searchPlan);
      mockedRunResearch.mockResolvedValue(
        runWith('SEARCH_THEN_FETCH', ['https://a.test']) as never,
      );
      await manager.run(input);
      expect(searchDoneParams()).toEqual({ count: 1, warnings: 0, round: 1 });
    });
  });

  it('returns only after research-service has answered: nothing downstream runs before', async () => {
    plan.mockResolvedValue({
      action: PlannedResearchAction.SEARCH,
      urls: [],
      query: 'cats',
      maxPages: 1,
      narration: '',
      thinking: '',
      decidedBy: 'm1',
      subQuestions: [],
      languages: [],
      depth: 1,
    });
    let release!: (value: unknown) => void;
    mockedRunResearch.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }) as never,
    );
    let modelStarted = false;
    const turn = manager.run(input).then(() => {
      modelStarted = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(modelStarted).toBe(false);
    release(runWith('SEARCH_THEN_FETCH', ['https://a.test']));
    await turn;
    expect(modelStarted).toBe(true);
  });
});
