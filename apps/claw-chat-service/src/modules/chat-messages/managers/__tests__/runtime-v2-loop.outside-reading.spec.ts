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

/** The first turn of a run that declared it asks before changes reads its link and its large file. */
const routed = {
  messageId: 'origin-1',
  threadId: 'thread-1',
  selectedProvider: 'OPENAI',
  selectedModel: 'gpt-4o',
  routingMode: 'MANUAL_MODEL',
} as never;
const LINK = 'summarise https://youtu.be/abc';

function loop(metadata: Record<string, unknown>) {
  const callProvider: Mock = vi.fn().mockResolvedValue({ content: 'The answer.' });
  const create = vi.fn().mockResolvedValue({ id: 'row' });
  const build = vi.fn(async () => ({
    context: { systemPrompt: 'base', threadMessages: [], mediaLinkEvidence: 'transcript' },
  }));
  const outsideReading = {
    linkRequest: vi.fn((linkText?: string) => (linkText === undefined ? {} : { linkText })),
    readFiles: vi.fn(async () => undefined),
  };
  const manager = new RuntimeV2LoopManager(
    {
      create,
      findById: vi.fn().mockResolvedValue({ id: 'origin-1', role: 'USER', metadata }),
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
  return { manager, build, create, outsideReading };
}

describe('RuntimeV2LoopManager outside reading', () => {
  it('passes the typed link to the gateway and marks the stored answer', async () => {
    const { manager, build, create, outsideReading } = loop({
      readOnly: true,
      outsideReading: true,
      clientIntent: LINK,
    });

    await manager.tryHandleRouted(routed);

    expect(build).toHaveBeenCalledWith(expect.objectContaining({ linkText: LINK }));
    expect(outsideReading.readFiles).toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ outsideTextUsed: true }),
      }),
    );
  });

  it('reads nothing for a run whose client did not declare it', async () => {
    const { manager, build, outsideReading } = loop({ readOnly: true, clientIntent: LINK });

    await manager.tryHandleRouted(routed);

    expect(build).not.toHaveBeenCalledWith(expect.objectContaining({ linkText: LINK }));
    expect(outsideReading.readFiles).not.toHaveBeenCalled();
  });
});
