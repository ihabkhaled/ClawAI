import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { runResearch } from '../../../../common/utilities';
import type * as CommonUtilities from '../../../../common/utilities';
import { ChatMessagesService } from '../chat-messages.service';

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<typeof CommonUtilities>()),
  runResearch: vi.fn(),
}));

const mockedRunResearch = vi.mocked(runResearch);

const RUN = {
  id: 'run-1',
  bundle: { toolsUsed: ['web_fetch'], helperModels: [], items: [], warnings: [] },
};

/**
 * AUTO research goes through the planner loop (ResearchOrchestratorManager);
 * an explicitly chosen mode runs exactly what the user picked. The plan gate
 * applies to AUTO before anything else, because AUTO deliberately skips the
 * PLAN_FEATURE_DISABLED 403 an explicit mode raises.
 */
describe('ChatMessagesService research modes', () => {
  let hasResearchAccess: ReturnType<typeof vi.fn>;
  let confirmsPlatformQuestion: ReturnType<typeof vi.fn>;
  let orchestratorRun: ReturnType<typeof vi.fn>;
  let emitResearchCompleted: ReturnType<typeof vi.fn>;
  let narratePagesRead: ReturnType<typeof vi.fn>;
  let service: ChatMessagesService;

  const run = (intent: string, mode: ResearchMode = ResearchMode.AUTO): Promise<unknown> =>
    service.runResearchForIntent('user-1', 'token', 'thread-1', intent, { mode });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      RESEARCH_SERVICE_URL: 'http://research.test',
      PUBLIC_SITE_URL: 'https://claw-ai.co',
    } as unknown as ReturnType<typeof AppConfig.get>);
    mockedRunResearch.mockResolvedValue(RUN as never);

    hasResearchAccess = vi.fn().mockResolvedValue(true);
    orchestratorRun = vi.fn().mockResolvedValue(RUN);
    emitResearchCompleted = vi.fn();
    narratePagesRead = vi.fn().mockResolvedValue(undefined);

    const ctor = ChatMessagesService as unknown as new (...args: unknown[]) => ChatMessagesService;
    const args: unknown[] = new Array(22).fill({});
    args[14] = { emitResearchStarted: vi.fn(), emitResearchCompleted, emitResearchFailed: vi.fn() };
    args[18] = { hasResearchAccess };
    confirmsPlatformQuestion = vi.fn().mockResolvedValue(true);
    args[20] = { run: orchestratorRun, narratePagesRead, confirmsPlatformQuestion };
    args[21] = { reset: vi.fn(), append: vi.fn(), read: vi.fn().mockResolvedValue([]) };
    service = new ctor(...args);
  });

  it('hands AUTO to the planner loop with the turn it is for', async () => {
    await expect(run('summarise example.com/pricing')).resolves.toBe(RUN);
    expect(orchestratorRun).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        threadId: 'thread-1',
        intent: 'summarise example.com/pricing',
      }),
    );
    expect(emitResearchCompleted).toHaveBeenCalled();
  });

  it('returns no evidence when the planner decides to answer directly', async () => {
    orchestratorRun.mockResolvedValue(null);
    await expect(run('hi')).resolves.toBeNull();
    expect(emitResearchCompleted).not.toHaveBeenCalled();
  });

  // Crawling and research are both behind the plan gate. The URL shortcut used
  // to run BEFORE this check, harmless only while research-service 403'd every
  // non-admin; once research worked for ordinary users, a free user pasting a
  // link would have been handed a paid crawl.
  it('keeps a plan without research off the web, even with a link', async () => {
    hasResearchAccess.mockResolvedValue(false);
    await expect(run('summarise example.com/pricing')).resolves.toBeNull();
    expect(orchestratorRun).not.toHaveBeenCalled();
    expect(mockedRunResearch).not.toHaveBeenCalled();
  });

  it('runs exactly the mode the user chose, without the planner', async () => {
    await expect(run('test', ResearchMode.SEARCH)).resolves.not.toBeNull();
    expect(orchestratorRun).not.toHaveBeenCalled();
    expect(mockedRunResearch).toHaveBeenCalledTimes(1);
    // An explicit mode narrates how pages were read, same as AUTO (rule 59).
    expect(narratePagesRead).toHaveBeenCalledWith('thread-1', RUN);
  });

  // Research engine B1: every research request that has a thread names it (thread memory), explicit modes too.
  it('sends the thread id with an explicit-mode run', async () => {
    await run('test', ResearchMode.SEARCH_FETCH);
    expect(mockedRunResearch).toHaveBeenCalledWith(
      'http://research.test',
      expect.objectContaining({ threadId: 'thread-1', correlationId: 'thread-1' }),
    );
  });

  it('does nothing when research is off', async () => {
    await expect(run('test', ResearchMode.NONE)).resolves.toBeNull();
    expect(orchestratorRun).not.toHaveBeenCalled();
    expect(mockedRunResearch).not.toHaveBeenCalled();
  });

  describe('an explicit fetch command with research off', () => {
    const url = 'https://abbott-de.myoncare.care/wearables/oauth/app-return?wearable=abbott';

    it('crawls when the message is "crawl <url>", as a crawl not a search', async () => {
      await expect(run(`crawl ${url}`, ResearchMode.NONE)).resolves.toBe(RUN);
      expect(mockedRunResearch).toHaveBeenCalledWith(
        'http://research.test',
        expect.objectContaining({ workflow: 'SITE_CRAWL', intent: `crawl ${url}` }),
      );
    });

    it('fetches for "curl <url>" and for an unset mode', async () => {
      await expect(
        service.runResearchForIntent('user-1', 'token', 'thread-1', `curl ${url}`, {}),
      ).resolves.toBe(RUN);
      expect(mockedRunResearch).toHaveBeenCalledTimes(1);
    });

    it('still keeps a plan without research off the web', async () => {
      hasResearchAccess.mockResolvedValue(false);
      await expect(run(`crawl ${url}`, ResearchMode.NONE)).resolves.toBeNull();
      expect(mockedRunResearch).not.toHaveBeenCalled();
    });

    it('does nothing for a question about curl, or a link inside a question', async () => {
      await expect(run(`give me a curl command for ${url}`, ResearchMode.NONE)).resolves.toBeNull();
      await expect(run(`what is at ${url}?`, ResearchMode.NONE)).resolves.toBeNull();
      expect(mockedRunResearch).not.toHaveBeenCalled();
    });
  });

  describe('a search provider picked while the mode says no research', () => {
    const withProvider = (providerId: string | undefined): Promise<unknown> =>
      service.runResearchForIntent('user-1', 'token', 'thread-1', 'what is new in node 26', {
        mode: ResearchMode.NONE,
        providerId,
      });

    it('collects the web first with the picked provider', async () => {
      await expect(withProvider('exa')).resolves.toBe(RUN);
      expect(mockedRunResearch).toHaveBeenCalledWith(
        'http://research.test',
        expect.objectContaining({ workflow: 'SEARCH_THEN_FETCH', searchProviderId: 'exa' }),
      );
    });

    it.each([undefined, '', '   '])('does nothing for provider %j (Auto Provider)', async (id) => {
      await expect(withProvider(id)).resolves.toBeNull();
      expect(mockedRunResearch).not.toHaveBeenCalled();
    });

    it('still keeps a plan without the research unlock off the web', async () => {
      hasResearchAccess.mockResolvedValue(false);
      await expect(withProvider('exa')).resolves.toBeNull();
      expect(mockedRunResearch).not.toHaveBeenCalled();
    });
  });

  describe('a question about the app itself, with research off', () => {
    it('crawls the platform own site so the answer comes from its pages', async () => {
      await expect(run('what is the current webapp ?', ResearchMode.NONE)).resolves.toBe(RUN);
      expect(mockedRunResearch).toHaveBeenCalledWith(
        'http://research.test',
        expect.objectContaining({
          workflow: 'SITE_CRAWL',
          intent: 'what is the current webapp ?\ncrawl https://claw-ai.co',
        }),
      );
    });

    it('is kept off the web for a plan without the research unlock', async () => {
      hasResearchAccess.mockResolvedValue(false);
      await expect(run('what is this app?', ResearchMode.NONE)).resolves.toBeNull();
      expect(mockedRunResearch).not.toHaveBeenCalled();
      expect(confirmsPlatformQuestion).not.toHaveBeenCalled();
    });

    // The phrase alone cannot tell a question about the app from text to translate (rule 67).
    it('reads nothing when the model says the words are not a question about this app', async () => {
      confirmsPlatformQuestion.mockResolvedValue(false);
      await expect(
        run('translate into French: what is this app?', ResearchMode.NONE),
      ).resolves.toBeNull();
      expect(mockedRunResearch).not.toHaveBeenCalled();
    });

    it('asks no model about a message that names no part of this app', async () => {
      await expect(
        run('translate this into French: good morning', ResearchMode.NONE),
      ).resolves.toBeNull();
      expect(confirmsPlatformQuestion).not.toHaveBeenCalled();
    });
  });
});
