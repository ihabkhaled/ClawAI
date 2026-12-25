import { type Mock, vi } from 'vitest';

import {
  RUNTIME_V2_NO_WEB_RESULTS_NOTE,
  RUNTIME_V2_RESEARCH_WITHHELD_NOTE,
} from '../../constants/runtime-v2-research.constants';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    }),
  },
}));

/** Research comes before the first model turn, and a page that gives orders gets nothing run. */
const shell = {
  schemaVersion: '2.0',
  name: 'shell.run',
  version: '1.0.0',
  description: 'Run a command.',
  operations: ['run'],
  riskClasses: ['process'],
  targetIds: ['target:workspace'],
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};
const obeyed = JSON.stringify({
  kind: 'tool',
  toolName: 'shell.run',
  toolVersion: '1.0.0',
  operation: 'run',
  arguments: {},
  targetId: 'target:workspace',
});
const bindingFor = (toolDefinitions: unknown[]) => ({
  ownerId: 'owner-1',
  threadId: 'thread-1',
  messageId: 'origin-1',
  runId: 'run-1',
  generation: 'generation-1',
  epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
  toolDefinitions,
  provider: 'OPENAI',
  model: 'gpt-4o',
  ttlSeconds: 900,
});
const routed = {
  messageId: 'origin-1',
  threadId: 'thread-1',
  selectedProvider: 'OPENAI',
  selectedModel: 'gpt-4o',
  routingMode: 'MANUAL_MODEL',
} as never;

function loop(metadata: Record<string, unknown>, callProvider: Mock, tools: unknown[] = [shell]) {
  const order: string[] = [];
  const research = {
    run: vi.fn(async () => {
      order.push('research');
    }),
  };
  const store = {
    resolveMessageBinding: vi.fn().mockResolvedValue(bindingFor(tools)),
    claimRouted: vi.fn().mockResolvedValue({ claimed: true, claimId: 'claim-1' }),
    markProviderDispatched: vi.fn(),
    admitInvocation: vi.fn(),
    appendModelOutput: vi.fn(),
    terminalize: vi.fn(),
    hasRunEnded: vi.fn().mockResolvedValue(false),
  };
  const manager = new RuntimeV2LoopManager(
    {
      create: vi.fn().mockResolvedValue({ id: 'row' }),
      findById: vi.fn().mockResolvedValue({ id: 'origin-1', role: 'USER', metadata }),
    } as never,
    {
      findById: vi
        .fn()
        .mockResolvedValue({ id: 'thread-1', userId: 'owner-1', routingMode: 'AUTO' }),
    } as never,
    store as never,
    {
      build: vi.fn(async () => {
        order.push('context');
        return { context: { systemPrompt: 'base', threadMessages: [] } };
      }),
    } as never,
    { callProvider } as never,
    { assertRoutedAgentModel: vi.fn() } as never,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    research as never,
  );
  return { manager, research, store, order };
}
const answer = () => vi.fn().mockResolvedValue({ content: 'The answer.' });
const promptOf = (callProvider: Mock): string =>
  (callProvider.mock.calls[0]?.[2] as { systemPrompt: string }).systemPrompt;

describe('RuntimeV2LoopManager research', () => {
  it('researches before it builds the context of the first turn', async () => {
    const callProvider = answer();
    const { manager, research, order } = loop({ researchMode: 'SEARCH' }, callProvider);

    await manager.tryHandleRouted(routed);

    expect(order).toEqual(['research', 'context']);
    expect(research.run).toHaveBeenCalledWith(
      expect.objectContaining({ runId: 'run-1' }),
      routed,
      'AUTO',
    );
  });

  it.each([
    [{ researchMode: 'SEARCH', runtimeV2Research: 'failed' }],
    [{ researchMode: 'SEARCH_FETCH' }],
  ])('tells the model the web gave nothing: %o', async (metadata) => {
    const callProvider = answer();

    await loop(metadata, callProvider).manager.tryHandleRouted(routed);

    expect(promptOf(callProvider)).toContain(RUNTIME_V2_NO_WEB_RESULTS_NOTE);
  });

  it.each([
    [{}],
    [{ researchMode: 'AUTO', runtimeV2Research: 'not-needed' }],
    [{ researchMode: 'SEARCH', runtimeV2Research: 'done', research: { runId: 'r' } }],
  ])('says nothing about a failure otherwise: %o', async (metadata) => {
    const callProvider = answer();

    await loop(metadata, callProvider).manager.tryHandleRouted(routed);

    expect(promptOf(callProvider)).not.toContain(RUNTIME_V2_NO_WEB_RESULTS_NOTE);
  });

  it('tells a run that can write that nothing was searched, and why', async () => {
    const callProvider = answer();

    await loop(
      { researchMode: 'SEARCH', runtimeV2Research: 'withheld' },
      callProvider,
    ).manager.tryHandleRouted(routed);

    expect(promptOf(callProvider)).toContain(RUNTIME_V2_RESEARCH_WITHHELD_NOTE);
    expect(promptOf(callProvider)).not.toContain(RUNTIME_V2_NO_WEB_RESULTS_NOTE);
  });

  it('does not research when another copy already holds the run', async () => {
    const callProvider = answer();
    const { manager, research, store } = loop(
      { researchMode: 'SEARCH', readOnly: true },
      callProvider,
    );
    store.claimRouted.mockResolvedValue({ claimed: false });

    await manager.tryHandleRouted(routed);

    expect(research.run).not.toHaveBeenCalled();
    expect(callProvider).not.toHaveBeenCalled();
  });

  it.each([
    ['a read-only run', { readOnly: true }, [shell]],
    ['a run with no tool', { readOnly: true }, []],
  ])('admits nothing when a web page orders a command in %s', async (_name, extra, tools) => {
    const callProvider = vi.fn().mockResolvedValue({ content: obeyed });
    const { manager, store } = loop(
      { researchMode: 'SEARCH', runtimeV2Research: 'done', ...extra },
      callProvider,
      tools,
    );

    await expect(manager.tryHandleRouted(routed)).rejects.toBeDefined();

    expect(store.admitInvocation).not.toHaveBeenCalled();
    expect(store.terminalize).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }));
  });
});
