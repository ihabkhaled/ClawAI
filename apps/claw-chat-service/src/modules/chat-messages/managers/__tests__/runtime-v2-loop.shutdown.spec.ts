import { type Mock, vi } from 'vitest';

import { TURN_INTERRUPTED_CODE } from '../../constants/turn-charge.constants';
import type { LiveTurn } from '../../types/turn-shutdown.types';
import { TurnAbandonedError } from '../../utilities/turn-charge.utility';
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

describe('RuntimeV2LoopManager handing a run back on shutdown', () => {
  const binding = {
    ownerId: 'owner_1',
    threadId: 'thread_1',
    messageId: 'message_1',
    runId: `run_${'a'.repeat(32)}`,
    generation: `gen_${'b'.repeat(32)}`,
    provider: 'GEMINI',
    model: 'gemini-2.5-flash',
    claimId: 'claim_0000001',
    epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
    toolDefinitions: [],
  };
  const payload = {
    messageId: 'message_1',
    threadId: 'thread_1',
    selectedProvider: 'GEMINI',
    selectedModel: 'gemini-2.5-flash',
    routingMode: 'MANUAL_MODEL',
  } as never;

  let callProvider: Mock;
  let store: {
    claimRouted: Mock;
    markProviderDispatched: Mock;
    resolveMessageBinding: Mock;
    hasRunEnded: Mock;
    terminalize: Mock;
  };
  let manager: RuntimeV2LoopManager;

  const liveTurn = (abandoned: boolean): LiveTurn => ({
    messageId: 'message_1',
    threadId: 'thread_1',
    waiting: false,
    generationStarted: false,
    abandoned,
    releaseRun: () => Promise.resolve(),
  });

  const startPendingRun = async (): Promise<LiveTurn> => {
    callProvider.mockReturnValue(new Promise(() => undefined));
    const live = liveTurn(false);
    void manager.tryHandleRouted(payload, live);
    await vi.waitFor(() => expect(callProvider).toHaveBeenCalledTimes(1));
    return live;
  };

  beforeEach(() => {
    callProvider = vi.fn();
    store = {
      claimRouted: vi.fn().mockResolvedValue({ claimed: true, claimId: 'claim_0000001' }),
      markProviderDispatched: vi.fn(),
      resolveMessageBinding: vi.fn().mockResolvedValue(binding),
      hasRunEnded: vi.fn().mockResolvedValue(false),
      terminalize: vi.fn().mockResolvedValue(undefined),
    };
    manager = new RuntimeV2LoopManager(
      { create: vi.fn(), findById: vi.fn().mockResolvedValue({ metadata: {} }) } as never,
      { findById: vi.fn().mockResolvedValue({ id: 'thread_1', userId: 'owner_1' }) } as never,
      store as never,
      { build: vi.fn().mockResolvedValue({ context: { systemPrompt: 'base' } }) } as never,
      { callProvider } as never,
      { assertRoutedAgentModel: vi.fn().mockResolvedValue(undefined) } as never,
    );
  });

  it('claims nothing for a turn already handed back', async () => {
    await expect(manager.tryHandleRouted(payload, liveTurn(true))).rejects.toBeInstanceOf(
      TurnAbandonedError,
    );

    expect(store.claimRouted).not.toHaveBeenCalled();
    expect(callProvider).not.toHaveBeenCalled();
  });

  it('ends a claimed run as failed with the interrupted code when it is released', async () => {
    const live = await startPendingRun();

    await live.releaseRun();

    expect(store.terminalize).toHaveBeenCalledTimes(1);
    expect(store.terminalize.mock.calls[0]?.[0]).toMatchObject({
      status: 'failed',
      claimId: 'claim_0000001',
      reason: { code: TURN_INTERRUPTED_CODE },
    });
  });

  it('ends the run when the stop came while the claim was being made', async () => {
    const live = liveTurn(false);
    store.claimRouted.mockImplementation(async () => {
      live.abandoned = true;
      await live.releaseRun();
      return { claimed: true, claimId: 'claim_0000001' };
    });

    await expect(manager.tryHandleRouted(payload, live)).rejects.toBeInstanceOf(TurnAbandonedError);

    expect(store.terminalize).toHaveBeenCalledTimes(1);
    expect(callProvider).not.toHaveBeenCalled();
  });

  it('does not fail the release when the run cannot be ended any more', async () => {
    store.terminalize.mockRejectedValue(new Error('run already ended'));
    const live = await startPendingRun();

    await expect(live.releaseRun()).resolves.toBeUndefined();

    expect(store.terminalize).toHaveBeenCalledTimes(1);
  });
});
