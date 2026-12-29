import { type Mock, vi } from 'vitest';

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

/** The request helper's notes reach a coding-agent run's first turn, and nothing else about the run changes. */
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

function loop(content: string, brief: Mock, callProvider: Mock, metadata: object = {}) {
  const store = {
    resolveMessageBinding: vi.fn().mockResolvedValue(bindingFor([shell])),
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
      findById: vi.fn().mockResolvedValue({ id: 'origin-1', role: 'USER', content, metadata }),
    } as never,
    {
      findById: vi
        .fn()
        .mockResolvedValue({ id: 'thread-1', userId: 'owner-1', routingMode: 'AUTO' }),
    } as never,
    store as never,
    {
      build: vi.fn(async () => ({ context: { systemPrompt: 'base', threadMessages: [] } })),
    } as never,
    { callProvider } as never,
    { assertRoutedAgentModel: vi.fn() } as never,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { brief } as never,
  );
  return { manager, store };
}
const answer = () => vi.fn().mockResolvedValue({ content: 'The answer.' });
const tailOf = (callProvider: Mock): string | undefined =>
  (callProvider.mock.calls[0]?.[2] as { systemPromptTail?: string }).systemPromptTail;
const request = 'add a login page to the app and write its tests';

describe('RuntimeV2LoopManager request helper', () => {
  it('adds the notes to the first turn, asked with the words of the user', async () => {
    const callProvider = answer();
    const brief = vi.fn().mockResolvedValue('Request notes: goal');

    await loop(request, brief, callProvider).manager.tryHandleRouted(routed);

    expect(brief).toHaveBeenCalledWith(request);
    expect(tailOf(callProvider)).toBe('Request notes: goal');
  });

  it('gives the helper the typed words, not the composed prompt', async () => {
    const brief = vi.fn().mockResolvedValue(null);
    const composed = `workspace notes\n\n${request}`;

    await loop(composed, brief, answer(), { clientIntent: request }).manager.tryHandleRouted(
      routed,
    );

    expect(brief).toHaveBeenCalledWith(request);
  });

  it('keeps the end of a long prompt when no typed words were sent', async () => {
    const brief = vi.fn().mockResolvedValue(null);

    await loop(`${'n'.repeat(9_000)} ${request}`, brief, answer()).manager.tryHandleRouted(routed);

    expect(brief.mock.calls[0]?.[0]).toHaveLength(4_000);
    expect(brief.mock.calls[0]?.[0]).toMatch(new RegExp(`${request}$`));
  });

  it.each([
    ['has nothing to say', vi.fn().mockResolvedValue(null)],
    ['fails', vi.fn().mockRejectedValue(new Error('down'))],
  ])('leaves the run unchanged when the helper %s', async (_name, brief) => {
    const callProvider = answer();

    await loop(request, brief, callProvider).manager.tryHandleRouted(routed);

    expect(callProvider).toHaveBeenCalledTimes(1);
    expect(tailOf(callProvider)).toBeUndefined();
  });

  it('asks nothing when the message has no words', async () => {
    const brief = vi.fn();

    await loop('?!', brief, answer()).manager.tryHandleRouted(routed);

    expect(brief).not.toHaveBeenCalled();
  });
});
