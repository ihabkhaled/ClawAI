import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { PLUGIN_TOOL_SURFACES } from '../constants/plugin-tools.constants';
import { PluginConnectOutcome } from '../enums/plugin-connect-state.enum';
import { PlatformNeedManager } from '../managers/platform-need.manager';
import type { PlatformTurnInput } from '../types/plugin-connect.types';
import { runInLocalOnlyScope } from '../utilities/local-only-turn.utility';
import {
  CAL_INSTALL,
  CALENDAR,
  candidateList,
  GIT_INSTALL,
  GITHUB,
  MESSAGE_ID,
  NEW_INSTALL,
  THREAD_ID,
  turnContext,
  USER_ID,
} from './helpers/platform-fixtures.helper';

const ISSUE = 'open an issue for this bug in my repo';

function input(overrides: Partial<PlatformTurnInput> = {}): PlatformTurnInput {
  return {
    context: turnContext(),
    userId: USER_ID,
    threadId: THREAD_ID,
    messageId: MESSAGE_ID,
    surface: ChatSurface.CHAT,
    text: ISSUE,
    ...overrides,
  };
}

/** A web client: it sent platformCards, so a turn may pause for a connect card (M3). */
function cardInput(overrides: Partial<PlatformTurnInput> = {}): PlatformTurnInput {
  return input({ context: turnContext({ platformCards: true }), ...overrides });
}

function build(verdict: unknown = { use: ['github'], connect: null }) {
  const port = {
    candidates: vi.fn().mockResolvedValue(candidateList()),
    create: vi.fn(),
    wait: vi.fn(),
  };
  const connect = { connect: vi.fn() };
  const planner = {
    askPlanner: vi.fn(async (_prompt: string, _tokens: number, parse: (raw: string) => unknown) =>
      verdict === null ? null : parse(JSON.stringify(verdict)),
    ),
  };
  return {
    port,
    connect,
    planner,
    manager: new PlatformNeedManager(port as never, connect as never, planner as never),
  };
}

describe('PlatformNeedManager', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the platform of the answer before for a follow-up that names nothing', async () => {
    const { manager, planner } = build();

    const out = await manager.prepare(input({ text: 'Try again', previousPlatforms: ['github'] }));

    expect(out.pluginRefs).toEqual([{ installId: GIT_INSTALL, label: 'GitHub' }]);
    expect(planner.askPlanner.mock.calls[0]?.[0]).toContain('The answer before used: github.');
  });

  it('asks no planner for "Try again" when the platform of the answer before is not connected', async () => {
    const { manager, planner } = build();

    await manager.prepare(input({ text: 'Try again', previousPlatforms: ['gone'] }));

    expect(planner.askPlanner).not.toHaveBeenCalled();
  });

  it('offers a connected platform to a message that never mentioned it', async () => {
    const { manager, planner } = build();

    const out = await manager.prepare(input());

    expect(out.pluginRefs).toEqual([{ installId: GIT_INSTALL, label: 'GitHub' }]);
    expect(out.platformAuto).toBe(true);
    expect(out.pluginTurn).toEqual({ threadId: THREAD_ID, messageId: MESSAGE_ID });
    expect(planner.askPlanner).toHaveBeenCalledTimes(1);
  });

  it.each([...PLUGIN_TOOL_SURFACES])(
    '%s: a message that needs a connected platform gets it',
    async (surface) => {
      const { manager } = build();

      const out = await manager.prepare(input({ surface }));

      expect(out.pluginRefs).toEqual([{ installId: GIT_INSTALL, label: 'GitHub' }]);
    },
  );

  it('is exactly today when nothing is relevant: no planner call for a plain message', async () => {
    const { manager, planner } = build();
    const context = turnContext();

    const out = await manager.prepare(
      input({ context, text: 'write me a short poem about the sea' }),
    );

    expect(out).toBe(context);
    expect(planner.askPlanner).not.toHaveBeenCalled();
  });

  it('is exactly today when the planner finds nothing relevant', async () => {
    const { manager } = build({ use: [], connect: null });
    const context = turnContext();

    await expect(manager.prepare(input({ context }))).resolves.toBe(context);
  });

  it("is exactly today when no planner model answers (never a keyword guess about the user's data)", async () => {
    const { manager } = build(null);
    const context = turnContext();

    await expect(manager.prepare(input({ context }))).resolves.toBe(context);
  });

  it('an @ mention wins: nothing is decided and nothing is asked', async () => {
    const { manager, port, planner } = build();
    const context = turnContext({ pluginRefs: [{ installId: CAL_INSTALL, label: 'Cal' }] });

    await expect(manager.prepare(input({ context }))).resolves.toBe(context);
    expect(port.candidates).not.toHaveBeenCalled();
    expect(planner.askPlanner).not.toHaveBeenCalled();
  });

  it.each([
    ChatSurface.REPAIR,
    ChatSurface.VERIFY,
    ChatSurface.CRITIC,
    ChatSurface.JUDGE,
    ChatSurface.AGENT,
    ChatSurface.DEEP_RESEARCH,
  ])('%s only rewrites or grades an answer: no platform tools, no card', async (surface) => {
    const { manager, port } = build();
    const context = turnContext();

    await expect(manager.prepare(input({ context, surface }))).resolves.toBe(context);
    expect(port.candidates).not.toHaveBeenCalled();
  });

  it('a local-only turn uses no platform and sends nothing out', async () => {
    const { manager, port, planner } = build();
    const context = turnContext();

    const out = await runInLocalOnlyScope({ models: [], mode: 'LOCAL_ONLY' } as never, async () =>
      manager.prepare(input({ context })),
    );

    expect(out).toBe(context);
    expect(port.candidates).not.toHaveBeenCalled();
    expect(planner.askPlanner).not.toHaveBeenCalled();
  });

  it('a turn with no thread yet (a lab on its first run) has nowhere to show a card', async () => {
    const { manager, port } = build();
    const context = turnContext();

    await expect(manager.prepare(input({ context, threadId: null }))).resolves.toBe(context);
    expect(port.candidates).not.toHaveBeenCalled();
  });

  it('plugin-service down: the turn goes on as before and nothing throws', async () => {
    const { manager, port, planner } = build();
    port.candidates.mockRejectedValue(new Error('ECONNREFUSED'));
    const context = turnContext();

    await expect(manager.prepare(input({ context }))).resolves.toBe(context);
    expect(planner.askPlanner).not.toHaveBeenCalled();
  });

  it('a planner that throws does not fail the turn', async () => {
    const { manager, planner } = build();
    planner.askPlanner.mockRejectedValue(new Error('boom'));
    const context = turnContext();

    await expect(manager.prepare(input({ context }))).resolves.toBe(context);
  });

  it('a platform the planner invented is dropped', async () => {
    const { manager } = build({ use: ['evil-server'], connect: 'evil-server' });
    const context = turnContext();

    await expect(manager.prepare(input({ context }))).resolves.toBe(context);
  });

  it('decides once per message: every lane and tier reuses the answer', async () => {
    const { manager, planner, port } = build();

    const [first, second] = await Promise.all([manager.prepare(input()), manager.prepare(input())]);
    const third = await manager.prepare(input());

    expect(first.pluginRefs).toEqual(second.pluginRefs);
    expect(third.pluginRefs).toEqual(first.pluginRefs);
    expect(planner.askPlanner).toHaveBeenCalledTimes(1);
    expect(port.candidates).toHaveBeenCalledTimes(1);
  });

  describe('the connect pause', () => {
    it('waits for the user, then goes on with the platform connected in the SAME turn', async () => {
      const { manager, connect } = build({ use: ['github'], connect: 'google-calendar' });
      connect.connect.mockResolvedValue({
        outcome: PluginConnectOutcome.CONNECTED,
        installId: NEW_INSTALL,
      });

      const out = await manager.prepare(cardInput({ text: 'add the bug review to my calendar' }));

      expect(connect.connect).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: USER_ID,
          threadId: THREAD_ID,
          messageId: MESSAGE_ID,
          slug: 'google-calendar',
        }),
      );
      expect(out.pluginRefs?.map((ref) => ref.installId)).toEqual([GIT_INSTALL, NEW_INSTALL]);
      expect(out.platformNotices).toEqual([
        { code: 'PLUGIN_CONNECTED', pluginSlug: 'google-calendar' },
      ]);
    });

    it('asks plugin-service for the install when the answer did not carry it', async () => {
      const { manager, connect, port } = build({ use: [], connect: 'google-calendar' });
      connect.connect.mockResolvedValue({ outcome: PluginConnectOutcome.CONNECTED });
      port.candidates
        .mockResolvedValueOnce(candidateList())
        .mockResolvedValueOnce(
          candidateList([GITHUB, { ...CALENDAR, connected: true, installId: CAL_INSTALL }]),
        );

      const out = await manager.prepare(cardInput({ text: 'what is on my calendar tomorrow' }));

      expect(out.pluginRefs).toEqual([{ installId: CAL_INSTALL, label: 'Google Calendar' }]);
    });

    it.each([
      [PluginConnectOutcome.DECLINED, 'PLUGIN_CONNECT_DECLINED'],
      [PluginConnectOutcome.EXPIRED, 'PLUGIN_CONNECT_EXPIRED'],
      [PluginConnectOutcome.UNAVAILABLE, 'PLUGIN_CONNECT_UNAVAILABLE'],
    ])(
      '%s: no tool, a notice on the answer, and the model is told plainly',
      async (outcome, code) => {
        const { manager, connect } = build({ use: [], connect: 'google-calendar' });
        connect.connect.mockResolvedValue({ outcome });

        const out = await manager.prepare(cardInput({ text: 'what is on my calendar tomorrow' }));

        expect(out.pluginRefs).toBeUndefined();
        expect(out.platformNotices).toEqual([{ code, pluginSlug: 'google-calendar' }]);
        expect(out.systemPrompt).toContain('google-calendar');
        expect(out.systemPrompt).toContain('Never claim you read or changed anything there');
      },
    );

    it('SKIPPED (the user said "never" earlier) says nothing at all', async () => {
      const { manager, connect } = build({ use: [], connect: 'google-calendar' });
      connect.connect.mockResolvedValue({ outcome: PluginConnectOutcome.SKIPPED });
      const context = turnContext({ platformCards: true });

      await expect(
        manager.prepare(cardInput({ context, text: 'what is on my calendar tomorrow' })),
      ).resolves.toBe(context);
    });

    it('Stop during the wait hands the turn an aborted signal and no tools', async () => {
      const { manager, connect } = build({ use: [], connect: 'google-calendar' });
      const stopped = new AbortController();
      stopped.abort();
      connect.connect.mockResolvedValue({
        outcome: PluginConnectOutcome.STOPPED,
        stopSignal: stopped.signal,
      });

      const out = await manager.prepare(cardInput({ text: 'what is on my calendar tomorrow' }));

      expect(out.userStopSignal?.aborted).toBe(true);
      expect(out.pluginRefs).toBeUndefined();
    });

    it('two lanes of one run pause once', async () => {
      const { manager, connect } = build({ use: [], connect: 'google-calendar' });
      connect.connect.mockResolvedValue({ outcome: PluginConnectOutcome.DECLINED });
      const text = 'what is on my calendar tomorrow';

      await Promise.all([
        manager.prepare(cardInput({ text })),
        manager.prepare(cardInput({ text })),
      ]);

      expect(connect.connect).toHaveBeenCalledTimes(1);
    });
  });
});
