// The chart line of the hidden platform block: absent while the switch is off, present and counted while it is on.
import { vi } from 'vitest';

import { type ChatMessage } from '../../../../generated/prisma';
import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import { PLATFORM_CHART_LINE } from '../../constants/platform-identity.constants';
import type { AssembledContext } from '../../types/context.types';
import { buildVideoPlannerPrompt } from '../../utilities/video-prompt.utility';
import { ContextAssemblyManager } from '../context-assembly.manager';
import { ContextComposerManager } from '../context-composer.manager';
import { CrossThreadRetrievalManager } from '../cross-thread-retrieval.manager';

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

const HISTORY = [
  {
    id: 'm1',
    threadId: 'thread-1',
    role: 'USER',
    content: 'Make a video about ClawAI',
    metadata: null,
    createdAt: new Date(Date.UTC(2026, 11, 30)),
  } as unknown as ChatMessage,
];

const managerFor = (chartsOn: boolean): ContextAssemblyManager =>
  new ContextAssemblyManager(
    new ContextComposerManager(),
    new CrossThreadRetrievalManager({
      findBranchRoot: async () => Promise.resolve(null),
      findCandidateThreads: async () => Promise.resolve([]),
      findMessagesForThreads: async () => Promise.resolve([]),
    } as never),
    { needsWeb: async () => ({ needsWeb: false, reason: 'test' }) } as never,
    { hasResearchAccess: async () => true, agentInputTokenLimit: async () => null } as never,
    undefined,
    undefined,
    undefined,
    {
      get: (definition: { key: string; default: unknown }) =>
        definition.key === 'chat.richAnswersChartsEnabled' ? chartsOn : definition.default,
    } as never,
  );

const assemble = async (
  chartsOn: boolean,
): Promise<{ manager: ContextAssemblyManager; context: AssembledContext }> => {
  const manager = managerFor(chartsOn);
  return { manager, context: await manager.assemble('u1', HISTORY) };
};

describe('the chart line of the platform block', () => {
  beforeEach(() => {
    appConfigGet.mockReturnValue({
      FILE_SERVICE_URL: 'http://file',
      MEMORY_SERVICE_URL: 'http://memory',
      WORKSPACE_SERVICE_URL: 'http://workspace',
      RESEARCH_SERVICE_URL: 'http://research',
    });
    httpRequest.mockResolvedValue({ ok: true, status: 200, data: { memories: [], packs: [] } });
  });

  it('switch off: no prompt names the format and nothing is marked', async () => {
    const { manager, context } = await assemble(false);

    expect(context.chartsOffered).toBe(false);
    expect(manager.buildPromptString(context)).not.toContain('```chart');
    expect(JSON.stringify(manager.buildChatMessages(context))).not.toContain('```chart');
  });

  it.each([ChatSurface.CHAT, ChatSurface.AGENT])(
    'switch on: both prompt forms of surface %s carry the line, and it is counted',
    async (platformSurface) => {
      const off = await assemble(false);
      const { manager, context } = await assemble(true);
      const onSurface = { ...context, platformSurface };

      expect(manager.buildPromptString(onSurface)).toContain(PLATFORM_CHART_LINE);
      expect(manager.buildChatMessages(onSurface)[0]?.content).toContain(PLATFORM_CHART_LINE);
      expect(context.modelBudget.systemOverheadTokens).toBeGreaterThan(
        off.context.modelBudget.systemOverheadTokens,
      );
    },
  );

  it('never reaches the video planner', async () => {
    const { context } = await assemble(true);

    expect(buildVideoPlannerPrompt('Make a video about ClawAI', context)).not.toContain('```chart');
  });
});
