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

/** An agent run's answer is stored with the web sources its model was shown. */
const routed = {
  messageId: 'origin-1',
  threadId: 'thread-1',
  selectedProvider: 'OPENAI',
  selectedModel: 'gpt-4o',
  routingMode: 'MANUAL_MODEL',
} as never;

const source = { title: 'Releases', url: 'https://nodejs.test/releases', snippet: 'Node 26' };

function loop(researchEvidence: unknown[] | undefined, content: string) {
  const callProvider: Mock = vi.fn().mockResolvedValue({ content });
  const create = vi.fn().mockResolvedValue({ id: 'row' });
  const build = vi.fn(async () => ({
    context: { systemPrompt: 'base', threadMessages: [], researchEvidence },
  }));
  const outsideReading = {
    linkRequest: vi.fn((linkText?: string) => (linkText === undefined ? {} : { linkText })),
    readFiles: vi.fn(async () => undefined),
  };
  const manager = new RuntimeV2LoopManager(
    {
      create,
      findById: vi.fn().mockResolvedValue({ id: 'origin-1', role: 'USER', metadata: {} }),
    } as never,
    {
      findById: vi
        .fn()
        .mockResolvedValue({ id: 'thread-1', userId: 'owner-1', routingMode: 'AUTO' }),
    } as never,
    {
      resolveMessageBinding: vi.fn().mockResolvedValue({
        ownerId: 'owner-1',
        threadId: 'thread-1',
        messageId: 'origin-1',
        runId: 'run-1',
        generation: 'generation-1',
        epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
        toolDefinitions: [],
        provider: 'OPENAI',
        model: 'gpt-4o',
        ttlSeconds: 900,
      }),
      claimRouted: vi.fn().mockResolvedValue({ claimed: true, claimId: 'claim-1' }),
      markProviderDispatched: vi.fn(),
      admitInvocation: vi.fn(),
      appendModelOutput: vi.fn(),
      terminalize: vi.fn(),
      hasRunEnded: vi.fn().mockResolvedValue(false),
    } as never,
    { build } as never,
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
    undefined,
    outsideReading as never,
  );
  return { manager, create };
}

describe('RuntimeV2LoopManager stored sources', () => {
  it('stores the numbered sources and links every kind of mark to them', async () => {
    const { manager, create } = loop([source, { ...source, title: null }], 'Node 26 【1】 [1, 2].');

    await manager.tryHandleRouted(routed);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Node 26 [1] [1][2].',
        metadata: expect.objectContaining({
          citations: [
            { index: 1, ...source },
            { index: 2, ...source, title: null },
          ],
        }),
      }),
    );
  });

  it.each([[[]], [undefined]])('stores no source list without web results', async (evidence) => {
    const { manager, create } = loop(evidence, 'Plain [1].');

    await manager.tryHandleRouted(routed);

    const [stored] = create.mock.calls[0] as [{ content: string; metadata: object }];
    expect(stored.content).toBe('Plain [1].');
    expect(stored.metadata).not.toHaveProperty('citations');
  });
});
