import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginConnectOutcome, PluginConnectState } from '../enums/plugin-connect-state.enum';
import { PlatformConnectManager } from '../managers/platform-connect.manager';
import type { PlatformConnectArgs } from '../types/plugin-connect.types';
import {
  cardOf,
  MESSAGE_ID,
  NEW_INSTALL,
  THREAD_ID,
  USER_ID,
} from './helpers/platform-fixtures.helper';

const ARGS: PlatformConnectArgs = {
  userId: USER_ID,
  threadId: THREAD_ID,
  messageId: MESSAGE_ID,
  surface: 'CHAT',
  slug: 'google-calendar',
};

function build(waits: Array<{ state: PluginConnectState; installId?: string } | Error> = []) {
  const port = {
    candidates: vi.fn(),
    create: vi.fn().mockResolvedValue({ kind: 'CARD', card: cardOf() }),
    wait: vi.fn(),
  };
  for (const wait of waits) {
    if (wait instanceof Error) port.wait.mockRejectedValueOnce(wait);
    else port.wait.mockResolvedValueOnce(wait);
  }
  const stream = {
    emitPluginConnectRequested: vi.fn(),
    emitPluginConnectResolved: vi.fn(),
  };
  return {
    port,
    stream,
    manager: new PlatformConnectManager(port as never, stream as never),
  };
}

describe('PlatformConnectManager', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('raises the card, announces it, and goes on when the user connects', async () => {
    const { manager, port, stream } = build([
      { state: PluginConnectState.PENDING },
      { state: PluginConnectState.CONNECTED, installId: NEW_INSTALL },
    ]);

    const result = await manager.connect(ARGS);

    expect(result.outcome).toBe(PluginConnectOutcome.CONNECTED);
    expect(result.installId).toBe(NEW_INSTALL);
    // The surface goes out as the caller named it; the owner is the message's owner.
    expect(port.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        slug: 'google-calendar',
        conversationId: THREAD_ID,
      }),
    );
    const requested = stream.emitPluginConnectRequested.mock.calls[0];
    expect(requested?.[0]).toBe(THREAD_ID);
    expect(requested?.[1]).toMatchObject({
      requestId: cardOf().requestId,
      slug: 'google-calendar',
      reason: 'NEEDS_INSTALL',
      messageId: MESSAGE_ID,
    });
    expect(stream.emitPluginConnectResolved.mock.calls[0]?.[1]).toMatchObject({
      outcome: PluginConnectOutcome.CONNECTED,
    });
  });

  it.each([
    [PluginConnectState.DECLINED, PluginConnectOutcome.DECLINED],
    [PluginConnectState.EXPIRED, PluginConnectOutcome.EXPIRED],
  ])('ends as %s when plugin-service says so', async (state, outcome) => {
    const { manager } = build([{ state }]);

    await expect(manager.connect(ARGS)).resolves.toMatchObject({ outcome });
  });

  it('is already connected: no card, no wait', async () => {
    const { manager, port, stream } = build();
    port.create.mockResolvedValue({ kind: 'CONNECTED', installId: NEW_INSTALL });

    await expect(manager.connect(ARGS)).resolves.toEqual({
      outcome: PluginConnectOutcome.CONNECTED,
      installId: NEW_INSTALL,
    });
    expect(port.wait).not.toHaveBeenCalled();
    expect(stream.emitPluginConnectRequested).not.toHaveBeenCalled();
  });

  it('says nothing when plugin-service says not to ask (the user already said no)', async () => {
    const { manager, port, stream } = build();
    port.create.mockResolvedValue({ kind: 'SKIPPED' });

    await expect(manager.connect(ARGS)).resolves.toEqual({ outcome: PluginConnectOutcome.SKIPPED });
    expect(stream.emitPluginConnectRequested).not.toHaveBeenCalled();
  });

  it('plugin-service down at the start: unavailable, nothing announced', async () => {
    const { manager, port, stream } = build();
    port.create.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(manager.connect(ARGS)).resolves.toEqual({
      outcome: PluginConnectOutcome.UNAVAILABLE,
    });
    expect(stream.emitPluginConnectRequested).not.toHaveBeenCalled();
  });

  it('plugin-service down while waiting: three failed waits end the pause', async () => {
    const down = new Error('down');
    const { manager, port, stream } = build([down, down, down, down]);

    const result = await manager.connect(ARGS);

    expect(result.outcome).toBe(PluginConnectOutcome.UNAVAILABLE);
    expect(port.wait).toHaveBeenCalledTimes(3);
    expect(stream.emitPluginConnectResolved.mock.calls[0]?.[1]).toMatchObject({
      outcome: PluginConnectOutcome.UNAVAILABLE,
    });
  });

  it('a request past its own deadline reads as expired without another call', async () => {
    const { manager, port } = build();
    port.create.mockResolvedValue({
      kind: 'CARD',
      card: cardOf({ expiresAt: new Date(Date.now() - 60_000).toISOString() }),
    });

    await expect(manager.connect(ARGS)).resolves.toMatchObject({
      outcome: PluginConnectOutcome.EXPIRED,
    });
    expect(port.wait).not.toHaveBeenCalled();
  });

  it('keeps asking in bounded slices while the user has not answered, then expires', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T12:00:00.000Z'));
    const { manager, port } = build();
    port.create.mockResolvedValue({
      kind: 'CARD',
      card: cardOf({ expiresAt: new Date(Date.now() + 50_000).toISOString() }),
    });
    port.wait.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 20_000);
      return { state: PluginConnectState.PENDING };
    });

    const result = await manager.connect(ARGS);

    expect(result.outcome).toBe(PluginConnectOutcome.EXPIRED);
    // 50 s of life plus the grace, in slices of at most 20 s: a handful of waits, never a loop.
    expect(port.wait.mock.calls.length).toBeLessThanOrEqual(4);
    expect(port.wait.mock.calls[0]?.[0].waitMs).toBeLessThanOrEqual(20_000);
  });

  it('Stop ends the wait at once and hands the turn an aborted signal', async () => {
    const { manager, port } = build();
    const stop = new AbortController();
    port.wait.mockImplementation(() => new Promise(() => {}));

    const pending = manager.connect({ ...ARGS, stopSignal: stop.signal });
    await vi.waitFor(() => expect(port.wait).toHaveBeenCalled());
    stop.abort();
    const result = await pending;

    expect(result.outcome).toBe(PluginConnectOutcome.STOPPED);
    expect(result.stopSignal?.aborted).toBe(true);
  });

  it('lanes that need the same platform share one card and one wait', async () => {
    const { manager, port, stream } = build([
      { state: PluginConnectState.CONNECTED, installId: NEW_INSTALL },
    ]);

    const [first, second] = await Promise.all([manager.connect(ARGS), manager.connect(ARGS)]);

    expect(first.outcome).toBe(PluginConnectOutcome.CONNECTED);
    expect(second).toBe(first);
    expect(port.create).toHaveBeenCalledTimes(1);
    expect(stream.emitPluginConnectRequested).toHaveBeenCalledTimes(1);
  });

  it('a second turn after the first finished raises its own card', async () => {
    const { manager, port } = build([
      { state: PluginConnectState.DECLINED },
      { state: PluginConnectState.DECLINED },
    ]);

    await manager.connect(ARGS);
    await manager.connect(ARGS);

    expect(port.create).toHaveBeenCalledTimes(2);
  });
});
