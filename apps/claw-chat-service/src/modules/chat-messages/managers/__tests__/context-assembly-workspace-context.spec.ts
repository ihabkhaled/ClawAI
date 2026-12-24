import { vi } from 'vitest';

import { ContextAssemblyManager } from '../context-assembly.manager';
import { ContextComposerManager } from '../context-composer.manager';
import { CrossThreadRetrievalManager } from '../cross-thread-retrieval.manager';
import { estimateTokensFromText } from '../../utilities/token-estimator.utility';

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

const LINE = 'lorem ipsum dolor sit amet '.repeat(40);
const history = Array.from({ length: 30 }, (_, i) => ({
  id: `h${String(i)}`,
  threadId: 't1',
  role: i % 2 === 0 ? 'USER' : 'ASSISTANT',
  content: `${String(i)} ${LINE}`,
  metadata: null,
  createdAt: new Date(Date.UTC(2026, 8, 19, 0, i)),
}));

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

describe('ContextAssemblyManager counts a run workspace context in the budget', () => {
  beforeEach(() => {
    appConfigGet.mockReturnValue({
      FILE_SERVICE_URL: 'http://file',
      MEMORY_SERVICE_URL: 'http://memory',
      WORKSPACE_SERVICE_URL: 'http://workspace',
      RESEARCH_SERVICE_URL: 'http://research',
      INTER_SERVICE_AUTH_TOKEN: 't',
    });
    httpRequest.mockImplementation(() => Promise.resolve({ ok: true, status: 200, data: [] }));
  });

  const assemble = (reservedPromptTokens?: number) =>
    manager().assemble(
      'u1',
      history as never,
      {
        contextWindowTokens: 8_192,
        maxTokens: 1_024,
        ...(reservedPromptTokens === undefined ? {} : { reservedPromptTokens }),
      } as never,
      undefined,
      undefined,
    );
  const historyTokens = (context: Awaited<ReturnType<typeof assemble>>): number =>
    estimateTokensFromText(context.threadMessages.map((message) => message.content).join('\n'));

  it('takes the reserved tokens out of the room history may use, never out of the answer', async () => {
    const without = await assemble();
    const reserved = 3_000;
    const withContext = await assemble(reserved);

    expect(without.modelBudget.toolOverheadTokens).toBe(0);
    expect(withContext.modelBudget.toolOverheadTokens).toBe(reserved);
    expect(withContext.modelBudget.reservedOutputTokens).toBe(
      without.modelBudget.reservedOutputTokens,
    );
    expect(withContext.modelBudget.availableInputTokens).toBe(
      without.modelBudget.availableInputTokens - reserved,
    );
  });

  it('keeps the history plus the reserved context inside the window', async () => {
    const reserved = 3_000;
    const withContext = await assemble(reserved);

    expect(historyTokens(withContext) + reserved).toBeLessThanOrEqual(8_192);
    expect(historyTokens(withContext)).toBeLessThan(historyTokens(await assemble()));
  });

  it('assembles a run without context exactly as before', async () => {
    const plain = await assemble();
    const zero = await assemble(0);

    expect(zero.modelBudget).toEqual(plain.modelBudget);
    expect(zero.threadMessages.map((message) => message.id)).toEqual(
      plain.threadMessages.map((message) => message.id),
    );
  });
});
