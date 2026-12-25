// The prompt of every surface is sized to the smaller of the model's window and the plan's per-call input limit.
import { vi } from 'vitest';

import { type ChatMessage } from '../../../../generated/prisma';
import { estimatePromptTokens } from '../../utilities/prompt-estimate.utility';
import { fitContextToLane } from '../../utilities/file-window-fit.utility';
import type { AssembledContext, FileContentResponse } from '../../types/context.types';
import type { ThreadSettings } from '../../types/execution.types';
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

const WHOLE_FILE = 'alpha beta gamma delta. '.repeat(20_000);

const turn = (index: number, role: string, content: string): ChatMessage =>
  ({
    id: `m${String(index)}`,
    threadId: 'thread-1',
    role,
    content,
    metadata: null,
    createdAt: new Date(Date.UTC(2026, 11, 5, 0, index)),
  }) as unknown as ChatMessage;

const history = (question: string): ChatMessage[] => [
  ...Array.from({ length: 40 }, (_, index) =>
    turn(index, index % 2 === 0 ? 'USER' : 'ASSISTANT', `old ${'history word '.repeat(600)}`),
  ),
  turn(40, 'USER', question),
];

const file = (): FileContentResponse =>
  ({
    id: 'f1',
    filename: 'big.txt',
    mimeType: 'text/plain',
    extractedText: WHOLE_FILE,
    content: null,
  }) as unknown as FileContentResponse;

const managerFor = (limit: number | null): ContextAssemblyManager =>
  new ContextAssemblyManager(
    new ContextComposerManager(),
    new CrossThreadRetrievalManager({
      findBranchRoot: async () => Promise.resolve(null),
      findCandidateThreads: async () => Promise.resolve([]),
      findMessagesForThreads: async () => Promise.resolve([]),
    } as never),
    { needsWeb: async () => ({ needsWeb: false, reason: 'test' }) } as never,
    {
      hasResearchAccess: async () => true,
      agentInputTokenLimit: async () => limit,
    } as never,
  );

const assemble = async (
  limit: number | null,
  settings: ThreadSettings,
  question = 'What does the file say?',
): Promise<{ context: AssembledContext; tokens: number }> => {
  const manager = managerFor(limit);
  const context = await manager.assemble('u1', history(question), settings, undefined, ['f1']);
  return { context, tokens: estimatePromptTokens(manager, context) };
};

/** Every prompt budget comes from `assemble`; the surfaces differ only in which window and provider they name. */
const SURFACES: ReadonlyArray<[string, ThreadSettings]> = [
  ['chat and regenerate', { provider: 'OPENAI', contextWindowTokens: 400_000 }],
  ['compare and labs (smallest lane, no provider)', { contextWindowTokens: 200_000 }],
  ['a lab with no known window', {}],
  ['a routed candidate', { provider: 'GEMINI', contextWindowTokens: 1_000_000 }],
];

const textOf = (context: AssembledContext): number =>
  context.fileContents[0]?.extractedText?.length ?? 0;

describe('prompt budget and the plan input limit', () => {
  beforeEach(() => {
    appConfigGet.mockReturnValue({
      FILE_SERVICE_URL: 'http://file',
      MEMORY_SERVICE_URL: 'http://memory',
      WORKSPACE_SERVICE_URL: 'http://workspace',
      RESEARCH_SERVICE_URL: 'http://research',
    });
    httpRequest.mockImplementation(async ({ url }: { url: string }) => ({
      ok: true,
      status: 200,
      data: url.startsWith('http://file') ? file() : { memories: [], packs: [] },
    }));
  });

  it.each(SURFACES)('%s: a limited plan shrinks to the limit', async (_name, settings) => {
    const { context, tokens } = await assemble(16_000, settings);

    expect(tokens).toBeLessThanOrEqual(16_000);
    expect(
      context.modelBudget.systemOverheadTokens + context.conversationManifest!.estimatedInputTokens,
    ).toBeLessThanOrEqual(16_000);
    expect(context.threadMessages.at(-1)?.content).toBe('What does the file say?');
    expect(textOf(context)).toBeGreaterThan(0);
  });

  it.each(SURFACES)('%s: no limit changes nothing', async (_name, settings) => {
    const free = await assemble(null, settings);
    const roomy = await assemble(2_000_000, settings);

    expect(free.tokens).toBe(roomy.tokens);
    expect(textOf(free.context)).toBe(textOf(roomy.context));
    expect(free.context.modelBudget.planInputTokens).toBeUndefined();
  });

  it('never cuts the own message: a long one that fits stays whole', async () => {
    const question = 'q'.repeat(40_000);
    const { context } = await assemble(16_000, SURFACES[0]![1], question);

    expect(context.threadMessages.at(-1)?.content).toBe(question);
    expect(context.modelBudget.planInputTokens).toBeDefined();
  });

  // Chat and regenerate, a Compare or lab lane, a model nobody knows the window of, and the agent's continuation all
  // select history here.
  it.each<[string, ThreadSettings]>([
    ['an 8k model', { provider: 'OPENAI', contextWindowTokens: 8_192 }],
    ['an 8k smallest lane', { contextWindowTokens: 8_192 }],
    ['an unknown window', {}],
    [
      'the agent on an 8k model',
      { provider: 'OPENAI', contextWindowTokens: 8_192, maxTokens: 2_000 },
    ],
  ])('a roomy plan keeps the window protection of %s', async (_name, settings) => {
    const question = 'q'.repeat(60_000);
    const unlimited = await assemble(null, settings, question);
    const limited = await assemble(128_000, settings, question);

    const own = limited.context.threadMessages.at(-1)?.content;
    expect(own).toBe(unlimited.context.threadMessages.at(-1)?.content);
    expect(own?.length).toBeLessThan(question.length);
  });

  it('leaves a message over the limit on its own for the usual refusal', async () => {
    const question = 'q'.repeat(80_000);
    const { context, tokens } = await assemble(16_000, SURFACES[0]![1], question);

    expect(context.threadMessages.at(-1)?.content).toBe(question);
    expect(tokens).toBeGreaterThan(16_000);
  });

  it('keeps the limit when one lane refits the files to its own bigger window', async () => {
    const { context } = await assemble(16_000, SURFACES[1]![1]);

    const lane = fitContextToLane(context, { contextWindowTokens: 1_000_000 }, 'file');

    expect(textOf(lane)).toBeLessThanOrEqual(16_000 * 4);
  });
});
