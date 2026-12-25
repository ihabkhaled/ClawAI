import { type Mock, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { ChatMessagesService } from '../../services/chat-messages.service';
import { RuntimeV2ResearchManager } from '../runtime-v2-research.manager';

/**
 * An agent run's AUTO research keeps a connected app's words off the web, by the same check as normal chat: the real
 * `ChatMessagesService` runs here, with only its collaborators faked.
 */
const GITHUB = { slug: 'github', name: 'GitHub', connected: true };
const ATLASSIAN = {
  slug: 'atlassian',
  name: 'Atlassian (Jira, Confluence, Bitbucket)',
  connected: true,
};
const binding = {
  ownerId: 'owner_1',
  threadId: 'thread_1',
  messageId: 'message_1',
  runId: 'run_1',
  provider: 'OPENAI',
  model: 'gpt-4o',
} as never;
const manual = { routingMode: 'MANUAL_MODEL' } as never;

type World = { orchestrate: Mock; updateMetadata: Mock; append: Mock; run: () => Promise<void> };

type WorldOptions = {
  mode?: ResearchMode;
  history?: unknown[];
  metadata?: object;
  /** The parent run's thread, newest message first, and who owns it. */
  parent?: { owner?: string; messages: unknown[] };
};

function world(content: string, options: WorldOptions = {}): World {
  const orchestrate = vi.fn().mockResolvedValue(null);
  const runner = Object.assign(Object.create(ChatMessagesService.prototype), {
    logger: { log: vi.fn(), warn: vi.fn() },
    platformNeed: { connected: vi.fn(async () => [GITHUB, ATLASSIAN]) },
    // Newest first, as the repository returns it.
    chatMessagesRepository: {
      findRecentByThreadId: vi.fn(async (threadId: string) =>
        threadId === 'thread_parent' ? (options.parent?.messages ?? []) : (options.history ?? []),
      ),
    },
    accessControlService: { hasResearchAccess: vi.fn(async () => true) },
    researchOrchestrator: { run: orchestrate, confirmsPlatformQuestion: vi.fn() },
    attachmentDigest: vi.fn(async () => ''),
    researchConversation: vi.fn(async () => ({ conversation: '', knownAddresses: {} })),
  });
  const updateMetadata = vi.fn().mockResolvedValue(undefined);
  const append = vi.fn().mockResolvedValue(undefined);
  const manager = new RuntimeV2ResearchManager(
    { get: () => runner } as never,
    {
      findById: vi.fn().mockResolvedValue({
        id: 'message_1',
        content,
        metadata: {
          researchMode: options.mode ?? ResearchMode.AUTO,
          readOnly: true,
          ...options.metadata,
        },
      }),
      updateMetadata,
      findRecentByThreadId: vi.fn(async () => options.parent?.messages ?? []),
    } as never,
    { hasRunEnded: vi.fn().mockResolvedValue(false) } as never,
    { hasResearchAccess: vi.fn().mockResolvedValue(true) } as never,
    { append } as never,
    { getController: vi.fn(), register: vi.fn(), release: vi.fn() } as never,
    { findById: vi.fn(async () => ({ userId: options.parent?.owner ?? 'owner_1' })) } as never,
  );
  return {
    orchestrate,
    updateMetadata,
    append,
    run: () => manager.run(binding, manual, null),
  };
}

describe('agent AUTO research and a connected app', () => {
  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      PUBLIC_SITE_URL: 'https://claw-ai.co',
    } as unknown as ReturnType<typeof AppConfig.get>);
  });

  it.each([
    ['the app is named', 'summarise what changed in Jira this week'],
    ['an object of the app is meant', 'add a note to the repo acme-private'],
    // A sub-agent is a run of its own on a fresh thread: its task text is all there is to read.
    ['a sub-agent is handed the task', 'Sub-task: list the open GitHub issues about billing'],
  ])('searches nothing when %s', async (_name, content) => {
    const w = world(content);

    await w.run();

    expect(w.orchestrate).not.toHaveBeenCalled();
    expect(w.updateMetadata.mock.calls[0]?.[1]).toMatchObject({ runtimeV2Research: 'not-needed' });
    expect(w.append).not.toHaveBeenCalled();
  });

  it('opens a link in the message and searches nothing', async () => {
    const w = world('compare my Jira ticket with https://example.com/spec');

    await w.run();

    expect(w.orchestrate).toHaveBeenCalledTimes(1);
    expect(w.orchestrate).toHaveBeenCalledWith(expect.objectContaining({ linksOnly: true }));
  });

  it('searches nothing on a follow-up to an answer that used an app', async () => {
    const w = world('and who is working on the second one?', {
      history: [
        { role: 'USER', content: 'and who is working on the second one?', metadata: {} },
        {
          role: 'ASSISTANT',
          content: 'Two tickets are open.',
          metadata: { pluginCalls: [{ pluginSlug: 'atlassian', tool: 'search', status: 'ok' }] },
        },
      ],
    });

    await w.run();

    expect(w.orchestrate).not.toHaveBeenCalled();
  });

  it('searches nothing when the app was mentioned with @', async () => {
    const w = world('what is new?', {
      metadata: {
        pluginRefs: [{ installId: '11111111-1111-4111-8111-111111111111', label: 'GitHub' }],
      },
    });

    await w.run();

    expect(w.orchestrate).not.toHaveBeenCalled();
  });

  it('still researches a question that is about no app', async () => {
    const w = world('what is the newest Node release?');

    await w.run();

    expect(w.orchestrate).toHaveBeenCalledWith(
      expect.objectContaining({ intent: 'what is the newest Node release?' }),
    );
    expect(w.orchestrate.mock.calls[0]?.[0]).not.toHaveProperty('linksOnly');
  });

  const child = { metadata: { parentThreadId: 'thread_parent' } };
  const ask = (content: string): unknown => ({ role: 'USER', content, metadata: {} });

  it('holds a sub-agent task that names no app while its parent run is held', async () => {
    const w = world('list the open items about billing', {
      ...child,
      parent: { messages: [ask('plan the Jira sprint')] },
    });

    await w.run();

    expect(w.orchestrate).not.toHaveBeenCalled();
    expect(w.updateMetadata.mock.calls[0]?.[1]).toMatchObject({ runtimeV2Research: 'not-needed' });
  });

  it('researches a sub-agent task whose parent run is about no app', async () => {
    const w = world('list the open items about billing', {
      ...child,
      parent: { messages: [ask('what is new in Node?')] },
    });

    await w.run();

    expect(w.orchestrate).toHaveBeenCalledTimes(1);
  });

  it('holds when the named parent thread belongs to someone else, without reading it', async () => {
    const w = world('what is new in Node?', {
      ...child,
      parent: { owner: 'owner_2', messages: [ask('what is new in Node?')] },
    });

    await w.run();

    expect(w.orchestrate).not.toHaveBeenCalled();
  });

  it('leaves an explicit Search by the user alone', async () => {
    const w = world('search the web for Jira automation rules', { mode: ResearchMode.SEARCH });
    const explicit = vi
      .spyOn(
        ChatMessagesService.prototype as unknown as { runExplicitResearch: () => Promise<null> },
        'runExplicitResearch',
      )
      .mockResolvedValue(null);

    await w.run();

    expect(explicit).toHaveBeenCalledTimes(1);
    explicit.mockRestore();
  });
});
