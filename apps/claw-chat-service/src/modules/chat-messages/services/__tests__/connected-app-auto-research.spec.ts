import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { ChatMessagesService } from '../chat-messages.service';

/**
 * A turn that uses a connected app must not be sent to web search by AUTO research: a private repository or
 * project name would leave for a search vendor. Research the user asks for explicitly still runs.
 */
type Dto = {
  content: string;
  researchMode?: ResearchMode;
  pluginRefs?: { installId: string; label: string }[];
};
type LabDto = {
  content: string;
  threadId?: string;
  researchMode?: ResearchMode;
  pluginRefs?: { installId: string; label: string }[];
};
type Internals = {
  withGatedResearch: (userId: string, dto: LabDto) => Promise<LabDto>;
  gatePromisedSearch: (
    turn: unknown,
    userId: string,
    pending: { query: string | null; signal: string },
  ) => Promise<object>;
  runResearchIfRequested: (
    userId: string,
    token: string,
    dto: Dto,
    threadId: string,
    provider?: string,
    model?: string,
  ) => Promise<unknown>;
  runResearchForIntent: unknown;
};

const GITHUB = { slug: 'github', name: 'GitHub', connected: true };
const ATLASSIAN = {
  slug: 'atlassian',
  name: 'Atlassian (Jira, Confluence, Bitbucket)',
  connected: true,
};
const REF = { installId: '11111111-1111-4111-8111-111111111111', label: 'GitHub' };

function build(options: { connected?: unknown[]; history?: unknown[] } = {}) {
  const research = vi.fn(async () => null);
  const connected = vi.fn(async () => options.connected ?? []);
  const service = Object.assign(Object.create(ChatMessagesService.prototype), {
    logger: { log: vi.fn(), warn: vi.fn() },
    platformNeed: { connected },
    chatMessagesRepository: {
      // Newest first, as the repository returns it.
      findRecentByThreadId: vi.fn(async () => options.history ?? []),
    },
    runResearchForIntent: research,
    accessControlService: {
      hasResearchAccess: vi.fn(async () => true),
      assertResearchAccess: vi.fn(async () => true),
    },
  }) as Internals;
  const send = (dto: Dto): Promise<unknown> =>
    service.runResearchIfRequested('user-1', 'token', dto, 'thread-1');
  return { send, research, connected, service };
}

describe('AUTO research on a turn that uses a connected app', () => {
  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      PUBLIC_SITE_URL: 'https://claw-ai.co',
    } as unknown as ReturnType<typeof AppConfig.get>);
  });

  it('does not run when the app was mentioned with @', async () => {
    const { send, research } = build();
    await send({ content: 'what is new?', researchMode: ResearchMode.AUTO, pluginRefs: [REF] });
    expect(research).not.toHaveBeenCalled();
  });

  it.each([
    ['names a connected app', 'show me my GitHub notifications now'],
    ['is about the objects of an app', 'add a file to the repo acme-private and commit it now'],
  ])('does not run when the message %s without @', async (_name, content) => {
    const { send, research } = build({ connected: [GITHUB] });
    await send({ content, researchMode: ResearchMode.AUTO });
    expect(research).not.toHaveBeenCalled();
  });

  it('does not run when the answer before used a connected app', async () => {
    const { send, research } = build({
      connected: [GITHUB],
      history: [
        { role: 'USER', content: 'and now?', metadata: null },
        {
          role: 'ASSISTANT',
          content: 'done',
          metadata: { pluginCalls: [{ pluginSlug: 'github' }] },
        },
      ],
    });
    await send({ content: 'and now?', researchMode: ResearchMode.AUTO });
    expect(research).not.toHaveBeenCalled();
  });

  it('runs when no app is connected, whatever the words', async () => {
    const { send, research } = build();
    await send({ content: 'latest release of the repo', researchMode: ResearchMode.AUTO });
    expect(research).toHaveBeenCalledTimes(1);
  });

  it('runs when an app is connected and the turn does not use it', async () => {
    const { send, research } = build({ connected: [GITHUB] });
    await send({ content: 'gold price today', researchMode: ResearchMode.AUTO });
    expect(research).toHaveBeenCalledTimes(1);
  });

  it('runs research the user asked for explicitly, app or not', async () => {
    const { send, research } = build({ connected: [GITHUB] });
    await send({
      content: 'search the web about my GitHub repo',
      researchMode: ResearchMode.SEARCH,
      pluginRefs: [REF],
    });
    expect(research).toHaveBeenCalledTimes(1);
  });
});

describe('ordinary questions of a user with a connected app keep web research', () => {
  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      PUBLIC_SITE_URL: 'https://claw-ai.co',
    } as unknown as ReturnType<typeof AppConfig.get>);
  });

  it.each([
    'when was the latest release of Node.js?',
    'what is the newest iPhone release date',
    'any news from the committee today',
    'is there a known issue with the new Windows update',
    'what is the price tag of the new console',
    'ما هي أكبر مشكلة في العالم اليوم',
    '今天的世界问题是什么',
    'how is the oil pipeline project going this week',
    'summarise https://example.com/post about the repo move',
  ])('runs for: %s', async (content) => {
    const { send, research } = build({ connected: [GITHUB] });
    await send({ content, researchMode: ResearchMode.AUTO });
    expect(research).toHaveBeenCalledTimes(1);
  });

  it.each([
    'show my open issues',
    'merge my branch into main now',
    'close ticket SCRUM-3 today',
    'what changed in issue #12 this week',
    'اعرض آخر تغييرات المستودع',
    'GitHub上最新的通知',
  ])('does not run for: %s', async (content) => {
    const { send, research } = build({ connected: [GITHUB] });
    await send({ content, researchMode: ResearchMode.AUTO });
    expect(research).not.toHaveBeenCalled();
  });
});

describe('the other chat surfaces keep the same private data off the web (rules/59)', () => {
  it('turns AUTO off for a lab whose prompt is about a connected app', async () => {
    const { service } = build({ connected: [GITHUB] });
    const out = await service.withGatedResearch('user-1', {
      content: 'what is open in the repo acme-private',
      researchMode: ResearchMode.AUTO,
    });
    expect(out.researchMode).toBe(ResearchMode.NONE);
  });

  it('turns AUTO off for a lab that mentioned an app', async () => {
    const { service } = build();
    const out = await service.withGatedResearch('user-1', {
      content: 'what is new?',
      researchMode: ResearchMode.AUTO,
      pluginRefs: [REF],
    });
    expect(out.researchMode).toBe(ResearchMode.NONE);
  });

  it.each([
    ['AUTO on an ordinary prompt', 'gold price today', ResearchMode.AUTO],
    ['research asked for explicitly', 'what is open in the repo', ResearchMode.SEARCH],
  ])('leaves %s alone', async (_name, content, researchMode) => {
    const { service } = build({ connected: [GITHUB] });
    const out = await service.withGatedResearch('user-1', { content, researchMode });
    expect(out.researchMode).toBe(researchMode);
  });
});

describe('a product name or a link does not let the words of an app turn out', () => {
  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      PUBLIC_SITE_URL: 'https://claw-ai.co',
    } as unknown as ReturnType<typeof AppConfig.get>);
  });

  it.each([
    ['is not searched', 'Use Jira and tell me the latest status of the launch ticket', 0],
    ['is searched when it is about something else', 'What is the gold price today in Cairo', 1],
  ])('a voice note %s', async (_name, extractedText, searches) => {
    const { service, research } = build({ connected: [ATLASSIAN] });
    Object.assign(service, {
      attachmentInfo: {
        textOnly: vi.fn(async () => [
          {
            mimeType: 'audio/webm',
            ingestionStatus: 'COMPLETED',
            extractedText,
          },
        ]),
      },
    });
    await service.runResearchIfRequested(
      'user-1',
      'token',
      { content: '', researchMode: ResearchMode.AUTO, fileIds: ['file-1'] } as Dto,
      'thread-1',
    );
    expect(research).toHaveBeenCalledTimes(searches);
  });

  const LINK = 'Use Jira: does SCRUM-4 match https://example.com/spec ?';

  it('normal chat: "Use Jira" is not searched', async () => {
    const { send, research } = build({ connected: [ATLASSIAN] });
    await send({
      content: 'Use Jira: what is the latest summary of the launch?',
      researchMode: ResearchMode.AUTO,
    });
    expect(research).not.toHaveBeenCalled();
  });

  it.each([
    ['the app is named', { content: LINK }, [ATLASSIAN]],
    [
      'the app is mentioned',
      { content: 'compare https://example.com/spec', pluginRefs: [REF] },
      [],
    ],
  ])('normal chat only opens the link when %s', async (_name, dto, connected) => {
    const { send, research } = build({ connected });
    await send({ ...dto, researchMode: ResearchMode.AUTO });
    expect(research).toHaveBeenCalledTimes(1);
    expect((research.mock.calls[0] as unknown[])[4]).toMatchObject({ linksOnly: true });
  });

  it('normal chat keeps full research for a link that is not about an app', async () => {
    const { send, research } = build({ connected: [ATLASSIAN] });
    await send({
      content: 'summarise https://example.com/post',
      researchMode: ResearchMode.AUTO,
    });
    expect((research.mock.calls[0] as unknown[])[4]).not.toHaveProperty('linksOnly');
  });

  it.each(['Use Jira: what is the latest summary of the launch?', LINK])(
    'Compare and the labs do not search: %s',
    async (content) => {
      const { service } = build({ connected: [ATLASSIAN] });
      const out = await service.withGatedResearch('user-1', {
        content,
        researchMode: ResearchMode.AUTO,
      });
      expect(out.researchMode).toBe(ResearchMode.NONE);
    },
  );
});

describe('a search the model promised on a platform turn', () => {
  const turn = (researchMode: ResearchMode, executed: object): unknown => ({
    latestUserMetadata: { researchMode },
    chronologicalMessages: [{ role: 'USER', content: 'what is open there?' }],
    context: { userId: 'user-1', threadMessages: [] },
    executed,
    originalPayload: { threadId: 'thread-1' },
  });
  const pending = { query: null, signal: 'promise' };

  it('is not made under AUTO', async () => {
    const { service } = build();
    const out = await service.gatePromisedSearch(
      turn(ResearchMode.AUTO, { pluginCalls: [] }),
      'user-1',
      pending,
    );
    expect(out).toHaveProperty('note');
  });

  it('is not made for words about a connected app whose tools were not offered', async () => {
    const { service } = build({ connected: [GITHUB] });
    const out = await service.gatePromisedSearch(
      {
        ...(turn(ResearchMode.AUTO, {}) as object),
        chronologicalMessages: [{ role: 'USER', content: 'what is new on my GitHub?' }],
      },
      'user-1',
      pending,
    );
    expect(out).toHaveProperty('note');
  });

  it.each([
    ['AUTO with no platform in the turn', ResearchMode.AUTO, {}],
    ['research the user asked for', ResearchMode.SEARCH, { pluginCalls: [] }],
  ])('is still made for %s', async (_name, mode, executed) => {
    const { service } = build();
    const out = await service.gatePromisedSearch(turn(mode, executed), 'user-1', pending);
    expect(out).toHaveProperty('pending');
  });
});
