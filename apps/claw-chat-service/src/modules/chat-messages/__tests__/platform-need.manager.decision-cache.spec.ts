import { describe, expect, it, vi } from 'vitest';

import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { PluginConnectOutcome } from '../enums/plugin-connect-state.enum';
import { PluginNoticeCode } from '../enums/plugin-notice-code.enum';
import { PlatformNeedManager } from '../managers/platform-need.manager';
import type { PlatformTurnInput } from '../types/plugin-connect.types';
import {
  candidateList,
  MESSAGE_ID,
  THREAD_ID,
  turnContext,
  USER_ID,
} from './helpers/platform-fixtures.helper';

// M2: one decision per message TEXT, and a decision that was only a fact of the moment is never remembered.

function build(verdicts: Array<unknown>) {
  const port = {
    candidates: vi.fn().mockResolvedValue(candidateList()),
    create: vi.fn(),
    wait: vi.fn(),
  };
  const connect = { connect: vi.fn() };
  const queue = [...verdicts];
  const planner = {
    askPlanner: vi.fn(async (_prompt: string, _tokens: number, parse: (raw: string) => unknown) => {
      const next = queue.shift();
      return next === null || next === undefined ? null : parse(JSON.stringify(next));
    }),
  };
  return {
    port,
    connect,
    planner,
    manager: new PlatformNeedManager(port as never, connect as never, planner as never),
  };
}

function turn(text: string, cards = true): PlatformTurnInput {
  return {
    context: turnContext(cards ? { platformCards: true } : {}),
    userId: USER_ID,
    threadId: THREAD_ID,
    messageId: MESSAGE_ID,
    surface: ChatSurface.CHAT,
    text,
  };
}

const ASK = 'open an issue for this bug in my repo';

describe('PlatformNeedManager decision cache', () => {
  it('the same message with other words is decided again (an edit)', async () => {
    const { manager, planner } = build([
      { use: ['github'], connect: null },
      { use: [], connect: null },
    ]);

    const before = await manager.prepare(turn(ASK));
    const after = await manager.prepare(turn('open an issue for the typo in my repo'));

    expect(planner.askPlanner).toHaveBeenCalledTimes(2);
    expect(before.pluginRefs).toBeDefined();
    expect(after.pluginRefs).toBeUndefined();
  });

  it('a planner that did not answer is asked again next time, not remembered', async () => {
    const { manager, planner } = build([null, { use: ['github'], connect: null }]);

    const first = await manager.prepare(turn(ASK));
    const second = await manager.prepare(turn(ASK));

    expect(first.pluginRefs).toBeUndefined();
    expect(second.pluginRefs).toBeDefined();
    expect(planner.askPlanner).toHaveBeenCalledTimes(2);
  });

  it('a platform list that could not be read is asked again next time', async () => {
    const { manager, port } = build([{ use: ['github'], connect: null }]);
    port.candidates.mockRejectedValueOnce(new Error('down'));

    await manager.prepare(turn(ASK));
    const second = await manager.prepare(turn(ASK));

    expect(second.pluginRefs).toBeDefined();
  });

  it('a Stop is used by the turn that met it and forgotten (Regenerate does not inherit it)', async () => {
    const { manager, connect } = build([
      { use: [], connect: 'google-calendar' },
      { use: [], connect: 'google-calendar' },
    ]);
    const stopped = new AbortController();
    stopped.abort();
    connect.connect.mockResolvedValueOnce({
      outcome: PluginConnectOutcome.STOPPED,
      stopSignal: stopped.signal,
    });
    connect.connect.mockResolvedValueOnce({ outcome: PluginConnectOutcome.SKIPPED });

    const first = await manager.prepare(turn('what is on my calendar tomorrow'));
    const second = await manager.prepare(turn('what is on my calendar tomorrow'));

    expect(first.userStopSignal?.aborted).toBe(true);
    expect(second.userStopSignal).toBeUndefined();
    expect(connect.connect).toHaveBeenCalledTimes(2);
  });

  it('an outage at the card is asked again, a decline is remembered for the same words', async () => {
    const { manager, connect } = build([
      { use: [], connect: 'google-calendar' },
      { use: [], connect: 'google-calendar' },
    ]);
    connect.connect.mockResolvedValueOnce({ outcome: PluginConnectOutcome.UNAVAILABLE });
    connect.connect.mockResolvedValueOnce({ outcome: PluginConnectOutcome.DECLINED });

    await manager.prepare(turn('what is on my calendar tomorrow'));
    const declined = await manager.prepare(turn('what is on my calendar tomorrow'));
    await manager.prepare(turn('what is on my calendar tomorrow'));

    expect(connect.connect).toHaveBeenCalledTimes(2);
    expect(declined.platformNotices?.[0]?.code).toBe(PluginNoticeCode.CONNECT_DECLINED);
  });
});
