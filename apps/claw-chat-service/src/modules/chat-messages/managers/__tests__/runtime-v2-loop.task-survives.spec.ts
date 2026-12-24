import { vi } from 'vitest';
import { ContextAssemblyManager } from '../context-assembly.manager';
import { ContextComposerManager } from '../context-composer.manager';
import { CrossThreadRetrievalManager } from '../cross-thread-retrieval.manager';
import { ChatContextGatewayManager } from '../chat-context-gateway.manager';
import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import { shortenToBudget } from '../../utilities/history-budget.utility';
import type { ChatMessage } from '../../../../generated/prisma';

const { appConfigGet, httpRequest } = vi.hoisted(() => ({
  appConfigGet: vi.fn(),
  httpRequest: vi.fn(),
}));

vi.mock('../../../../common/utilities', () => ({
  buildInterServiceAuthHeader: vi.fn(() => 'Service t'),
  httpRequest,
  mapResearchModeToWorkflow: vi.fn(),
  runResearch: vi.fn(),
}));
vi.mock('../../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

interface Row {
  id: string;
  threadId: string;
  role: 'USER' | 'ASSISTANT' | 'TOOL';
  content: string;
  metadata: null;
  createdAt: Date;
}

const TASK_ID = 'task';

function row(id: string, role: Row['role'], content: string, minute: number, threadId = 't1'): Row {
  return {
    id,
    threadId,
    role,
    content,
    metadata: null,
    createdAt: new Date(Date.UTC(2026, 8, 19, 0, minute)),
  };
}

// The task first, then n TOOL rows: the shape of a long agent loop.
function loop(toolRows: number, taskText: string, toolText: (i: number) => string): Row[] {
  return [
    row(TASK_ID, 'USER', taskText, 0),
    ...Array.from({ length: toolRows }, (_, i) =>
      row(`tool${String(i)}`, 'TOOL', toolText(i), i + 1),
    ),
  ];
}

function manager(): ContextAssemblyManager {
  return new ContextAssemblyManager(
    new ContextComposerManager(),
    new CrossThreadRetrievalManager({
      findBranchRoot: async () => Promise.resolve(null),
      findCandidateThreads: async () => Promise.resolve([]),
      findMessagesForThreads: async () => Promise.resolve([]),
    } as never),
    { needsWeb: async () => ({ needsWeb: false, reason: 'test' }) } as never,
    { hasResearchAccess: async () => true } as never,
  );
}

// `stored` is every row of every thread the fake database holds.
function setup(stored: Row[], windowTokens: number) {
  const findById = vi.fn(async (id: string) =>
    Promise.resolve(stored.find((candidate) => candidate.id === id) ?? null),
  );
  const gateway = new ChatContextGatewayManager(
    {
      // Newest first, like the real repository.
      findRecentByThreadId: async (threadId: string, limit: number) =>
        Promise.resolve(
          stored
            .filter((candidate) => candidate.threadId === threadId)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .slice(0, limit),
        ),
      findById,
    } as never,
    {
      findById: async () =>
        Promise.resolve({
          id: 't1',
          systemPrompt: null,
          maxTokens: 1_024,
          contextPackIds: [],
          useCrossThreadContext: false,
        }),
    } as never,
    manager(),
    { findContextWindowTokens: async () => Promise.resolve(windowTokens) } as never,
  );
  const threadMessages = async (pinnedMessageId?: string): Promise<ChatMessage[]> => {
    const bundle = await gateway.build({
      userId: 'u1',
      threadId: 't1',
      surface: ChatSurface.COMPARE,
      laneTargets: [{ provider: 'TEST', model: 'm' }],
      historyLimit: 60,
      ...(pinnedMessageId === undefined ? {} : { pinnedMessageId }),
    });
    return bundle.context.threadMessages;
  };
  return { findById, threadMessages };
}

const idsOf = (messages: ChatMessage[]): string[] => messages.map((message) => message.id);
const newest60 = Array.from({ length: 60 }, (_, i) => `tool${String(i + 40)}`);

describe('a long tool loop keeps the user task', () => {
  beforeEach(() => {
    appConfigGet.mockReturnValue({
      FILE_SERVICE_URL: 'http://file',
      MEMORY_SERVICE_URL: 'http://memory',
      WORKSPACE_SERVICE_URL: 'http://workspace',
      RESEARCH_SERVICE_URL: 'http://research',
      INTER_SERVICE_AUTH_TOKEN: 't',
    });
    httpRequest.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        data: { memories: [], items: [], packs: [] },
      }),
    );
  });

  it('puts the pinned task first, once, and keeps the newest TOOL row last', async () => {
    const { threadMessages, findById } = setup(
      loop(100, 'Fix the build.', () => 'ok'),
      200_000,
    );

    const ids = idsOf(await threadMessages(TASK_ID));

    expect(findById).toHaveBeenCalledWith(TASK_ID);
    expect(ids).toHaveLength(60);
    expect(ids[0]).toBe(TASK_ID);
    expect(ids.filter((id) => id === TASK_ID)).toHaveLength(1);
    expect(ids.at(-1)).toBe('tool99');
  });

  it('does not duplicate the task or read it again while it is inside the window', async () => {
    const { threadMessages, findById } = setup(
      loop(10, 'Fix the build.', () => 'ok'),
      200_000,
    );

    const ids = idsOf(await threadMessages(TASK_ID));

    expect(findById).not.toHaveBeenCalled();
    expect(ids).toHaveLength(11);
    expect(ids[0]).toBe(TASK_ID);
    expect(ids.filter((id) => id === TASK_ID)).toHaveLength(1);
  });

  it('refuses a pinned message of another thread', async () => {
    const stored = [
      ...loop(100, 'Fix the build.', () => 'ok'),
      row('foreign', 'USER', 'x', 0, 't2'),
    ];
    const { threadMessages, findById } = setup(stored, 200_000);

    const ids = idsOf(await threadMessages('foreign'));

    expect(findById).toHaveBeenCalledWith('foreign');
    expect(ids).not.toContain('foreign');
    expect(ids).toEqual(newest60);
  });

  it('goes on with the plain window when the pinned id does not exist', async () => {
    const { threadMessages } = setup(
      loop(100, 'Fix the build.', () => 'ok'),
      200_000,
    );

    const ids = idsOf(await threadMessages('missing'));

    expect(ids).toEqual(newest60);
  });

  it('returns exactly the 60 newest rows without a pinned message', async () => {
    const { threadMessages, findById } = setup(
      loop(100, 'Fix the build.', () => 'ok'),
      200_000,
    );

    const ids = idsOf(await threadMessages());

    expect(findById).not.toHaveBeenCalled();
    expect(ids).toEqual(newest60);
  });

  it('keeps a 6,000-character task whole when 60 rows of 10,000 characters fill a small window', async () => {
    const task = 'Refactor the billing module and keep every test green. '
      .repeat(120)
      .slice(0, 6_000);
    const { threadMessages } = setup(
      loop(100, task, (i) => `${String(i)} ${'tool output '.repeat(1_000)}`.slice(0, 10_000)),
      8_192,
    );

    const messages = await threadMessages(TASK_ID);

    expect(messages[0]?.id).toBe(TASK_ID);
    expect(messages[0]?.content).toBe(task);
    expect(messages[0]?.content).toHaveLength(6_000);
  });
});

describe('shortenToBudget without TOOL rows', () => {
  const chat = (count: number, size: number): ChatMessage[] =>
    Array.from(
      { length: count },
      (_, i) =>
        row(`m${String(i)}`, i % 2 === 0 ? 'USER' : 'ASSISTANT', 'w'.repeat(size), i) as never,
    );

  it('leaves messages that fit untouched', () => {
    const messages = chat(4, 100);

    expect(shortenToBudget(messages, 100_000)).toEqual(messages);
  });

  it('cuts the older rows evenly, as before', () => {
    const messages = chat(10, 4_000);

    const result = shortenToBudget(messages, 1_000);
    const older = result.slice(0, -1).map((message) => message.content.length);

    expect(result.map((message) => message.id)).toEqual(messages.map((message) => message.id));
    expect(older.every((length) => length === older[0])).toBe(true);
    expect(older[0]).toBeLessThan(4_000);
    expect(result.every((message) => message.content.length <= 4_000)).toBe(true);
  });
});
