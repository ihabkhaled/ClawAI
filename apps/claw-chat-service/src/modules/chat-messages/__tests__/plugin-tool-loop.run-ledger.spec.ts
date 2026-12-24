import { describe, expect, it, vi } from 'vitest';

import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import type { PluginConsentPort } from '../clients/plugin-consent.port';
import type { PluginInvokePort } from '../clients/plugin-invoke.port';
import { PluginConsentState } from '../enums/plugin-consent-state.enum';
import { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
import { PlatformPauseLimiter } from '../managers/platform-pause-limiter.manager';
import { PluginToolLoopManager } from '../managers/plugin-tool-loop.manager';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type {
  PluginInvokeRequest,
  PluginInvokeResult,
  PluginModelRound,
  ResolvedPluginTool,
} from '../types/plugin-tools.types';
import type { NormalizedToolCall } from '../types/provider-tool.types';
import { startsTainted } from '../utilities/plugin-taint.utility';

// The chat half of the run ledger (B1), the taint start (H5), Stop on a card (L1), cards only for a client that sent
// platformCards (M3), zero retention (M8) and the pause limit (M9). Real loop manager, fake plugin-service ports.

const INSTALL = '22222222-2222-4222-8222-222222222222';
const REQUEST = '33333333-3333-4333-8333-333333333333';
const WRITE_TOOL: ResolvedPluginTool = {
  nativeName: 'plugin_mail_send',
  installId: INSTALL,
  pluginSlug: 'mail',
  toolName: 'send',
  title: 'Send mail',
  description: 'Sends one email.',
  inputSchema: { type: 'object' },
  riskLevel: 'WRITE',
};
const CARD = {
  requestId: REQUEST,
  expiresAt: new Date(Date.now() + 120_000).toISOString(),
  argsPreview: '{"to":"a@b.c"}',
  options: { allowChat: true, always: true, alwaysNeedsConfirmation: false },
};
const OK: PluginInvokeResult = {
  status: PluginInvokeStatus.OK,
  content: 'sent',
  truncated: false,
  durationMs: 3,
};
const ASKED: PluginInvokeResult = {
  status: PluginInvokeStatus.CONSENT_REQUIRED,
  truncated: false,
  durationMs: 2,
  callId: 'chat-abc-123456',
  consent: CARD,
};

function context(extra: Partial<AssembledContext> = {}): AssembledContext {
  return {
    userId: 'user-1',
    systemPrompt: 'Be brief.',
    threadMessages: [],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    platformSurface: ChatSurface.COMPARE,
    pluginRefs: [{ installId: INSTALL, label: 'Mail' }],
    ...extra,
  } as unknown as AssembledContext;
}

function callOf(id: string, to: string): NormalizedToolCall {
  return {
    callId: id,
    nativeName: WRITE_TOOL.nativeName,
    toolName: WRITE_TOOL.nativeName,
    toolVersion: '1',
    operation: 'call',
    targetId: INSTALL,
    arguments: { to },
  };
}

function reply(content: string, toolCalls?: NormalizedToolCall[]): LlmResponse {
  return { content, provider: 'p', model: 'm', toolCalls } as LlmResponse;
}

interface Rig {
  invocations: PluginInvokeRequest[];
  waits: Array<{ requestId: string; waitMs: number; zeroRetention?: boolean }>;
  loop: PluginToolLoopManager;
  plugins: PluginInvokePort;
}

function rig(options: {
  invoke?: (request: PluginInvokeRequest) => PluginInvokeResult | Promise<PluginInvokeResult>;
  waitFor?: (signal?: undefined) => Promise<PluginConsentState>;
  limiter?: PlatformPauseLimiter;
}): Rig {
  const invocations: PluginInvokeRequest[] = [];
  const waits: Rig['waits'] = [];
  const plugins: PluginInvokePort = {
    resolve: vi.fn(async () => ({
      tools: [WRITE_TOOL],
      systemBlock: '',
      limits: { maxRounds: 3, maxCallsPerTurn: 6, timeoutMs: 30_000 },
      notices: [],
    })),
    invoke: vi.fn(async (request: PluginInvokeRequest) => {
      invocations.push(request);
      return options.invoke === undefined ? OK : options.invoke(request);
    }),
  };
  const consent: PluginConsentPort = {
    wait: vi.fn(async (request) => {
      waits.push({
        requestId: request.requestId,
        waitMs: request.waitMs,
        zeroRetention: request.zeroRetention,
      });
      return options.waitFor === undefined ? PluginConsentState.APPROVED : options.waitFor();
    }),
  };
  const stream = { emitPluginConsentRequested: vi.fn(), emitPluginConsentResolved: vi.fn() };
  return {
    invocations,
    waits,
    plugins,
    loop: new PluginToolLoopManager(plugins, consent, stream as never, undefined, options.limiter),
  };
}

async function runLane(
  r: Rig,
  input: {
    calls: NormalizedToolCall[];
    context?: AssembledContext;
    runId?: string;
    messageId?: string;
    zeroRetention?: boolean;
  },
) {
  const queue = [reply('', input.calls), reply('final answer')];
  const seen: PluginModelRound[] = [];
  const out = await r.loop.run({
    context: input.context ?? context({ platformCards: true }),
    executionOptions: undefined,
    callModel: vi.fn(async (round: PluginModelRound) => {
      seen.push(round);
      const next = queue.shift();
      if (next === undefined) throw new Error('model called too often');
      return next;
    }),
    threadId: 'thread-1',
    messageId: input.messageId ?? 'msg-1',
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    ...(input.zeroRetention === true ? { zeroRetention: true } : {}),
  });
  return { out, seen };
}

/** What plugin-service's ledger does for a write: the first owner of (run, tool) writes, every other loop replays. */
function ledgerLikeService(): {
  invoke: (request: PluginInvokeRequest) => PluginInvokeResult;
  writes: string[];
} {
  const owners = new Map<string, string>();
  const writes: string[] = [];
  return {
    writes,
    invoke: (request) => {
      const run = request.run;
      if (run === undefined) {
        writes.push(JSON.stringify(request.args));
        return OK;
      }
      const key = `${run.id}|${request.installId}|${request.toolName}`;
      const owner = owners.get(key) ?? run.owner;
      owners.set(key, owner);
      if (owner !== run.owner) {
        return { ...OK, content: 'already done in this request' };
      }
      writes.push(JSON.stringify(request.args));
      return OK;
    },
  };
}

describe('B1: every call of one user request carries the same run id', () => {
  it('four Compare lanes with different wording share one run id, each with its own loop owner', async () => {
    const service = ledgerLikeService();
    const r = rig({ invoke: service.invoke });
    const wording = [
      'mail Sam the report',
      'send Sam the numbers',
      'email report to Sam',
      'ping Sam',
    ];

    await Promise.all(
      wording.map((text, lane) =>
        runLane(r, {
          runId: 'run-1',
          calls: [callOf(`c${lane}`, `${text}@x.test`)],
          context: context({ platformCards: true, platformAuto: false }),
        }),
      ),
    );

    expect(r.invocations).toHaveLength(4);
    expect(new Set(r.invocations.map((request) => request.run?.id))).toEqual(new Set(['run-1']));
    expect(new Set(r.invocations.map((request) => request.run?.owner)).size).toBe(4);
    expect(r.invocations.every((request) => request.run?.ordinal === 0)).toBe(true);
    // The service side (see the plugin-service ledger spec) writes once; here the fake proves only one lane owns it.
    expect(service.writes).toHaveLength(1);
  });

  it('a second deliberate write of the same tool in one loop gets the next ordinal, a different tool starts at 0', async () => {
    const r = rig({});

    await runLane(r, {
      runId: 'run-2',
      calls: [callOf('a', 'one@x.test'), callOf('b', 'two@x.test')],
    });

    expect(r.invocations.map((request) => request.run?.ordinal)).toEqual([0, 1]);
    expect(new Set(r.invocations.map((request) => request.run?.owner)).size).toBe(1);
  });

  it('a fallback or a redelivery of the same user message sends the same run id again', async () => {
    const r = rig({});

    await runLane(r, { runId: 'run-3', calls: [callOf('a', 'one@x.test')] });
    await runLane(r, { runId: 'run-3', calls: [callOf('a', 'one@x.test')] });

    expect(r.invocations.map((request) => request.run?.id)).toEqual(['run-3', 'run-3']);
  });

  it('with no run id, the message id stands in; with neither, the call carries no run at all', async () => {
    const r = rig({});

    await runLane(r, { calls: [callOf('a', 'one@x.test')], messageId: 'msg-9' });
    await runLane(r, { calls: [callOf('a', 'one@x.test')], messageId: '' });

    expect(r.invocations[0]?.run?.id).toBe('msg-9');
    expect(r.invocations[1]?.run).toBeUndefined();
  });

  it('the resume after a yes keeps the same run place as the first ask (one call, not two)', async () => {
    const r = rig({
      invoke: (request) => (request.consentRequestId === undefined ? ASKED : OK),
    });

    await runLane(r, { runId: 'run-4', calls: [callOf('a', 'one@x.test')] });

    expect(r.invocations).toHaveLength(2);
    expect(r.invocations[1]?.run).toEqual(r.invocations[0]?.run);
    expect(r.invocations[1]?.run?.ordinal).toBe(0);
  });

  it('a very long run id is cut to the bound the service accepts', async () => {
    const r = rig({});

    await runLane(r, { runId: 'x'.repeat(400), calls: [callOf('a', 'one@x.test')] });

    expect(r.invocations[0]?.run?.id.length).toBeLessThanOrEqual(120);
  });
});

describe('M8: zero retention reaches plugin-service', () => {
  it('the invoke and the card wait both carry the flag, and a normal turn carries none', async () => {
    const r = rig({ invoke: (request) => (request.consentRequestId === undefined ? ASKED : OK) });
    await runLane(r, { runId: 'z1', zeroRetention: true, calls: [callOf('a', 'one@x.test')] });
    expect(r.invocations.every((request) => request.zeroRetention === true)).toBe(true);
    expect(r.waits[0]?.zeroRetention).toBe(true);

    const plain = rig({
      invoke: (request) => (request.consentRequestId === undefined ? ASKED : OK),
    });
    await runLane(plain, { runId: 'z2', calls: [callOf('a', 'one@x.test')] });
    expect(plain.invocations.some((request) => request.zeroRetention !== undefined)).toBe(false);
    expect(plain.waits[0]?.zeroRetention).toBeUndefined();
  });
});

describe('M3: only a client that sent platformCards waits on a card', () => {
  const asks = (request: PluginInvokeRequest) =>
    request.consentRequestId === undefined ? ASKED : OK;

  it('platformCards true: parks on the card and resumes after a yes', async () => {
    const r = rig({ invoke: asks });
    await runLane(r, { runId: 'm3a', calls: [callOf('a', 'one@x.test')] });
    expect(r.waits).toHaveLength(1);
    expect(r.invocations).toHaveLength(2);
  });

  it.each([[undefined], [false]])(
    'platformCards %s: answers at once, never waits, never runs the write',
    async (flag) => {
      const r = rig({ invoke: asks });
      const { out } = await runLane(r, {
        runId: 'm3b',
        calls: [callOf('a', 'one@x.test')],
        context: context(flag === undefined ? {} : { platformCards: flag }),
      });
      expect(r.waits).toHaveLength(0);
      expect(r.invocations).toHaveLength(1);
      expect(out.pluginNotices?.map((notice) => notice.code)).toContain(
        'PLUGIN_CONSENT_NOT_AVAILABLE',
      );
    },
  );
});

describe('M9: waiting answers are limited', () => {
  it('over the per-user limit the write is not made and the model is told, with no card wait', async () => {
    const limiter = new PlatformPauseLimiter();
    const held = [limiter.enter('user-1'), limiter.enter('user-1'), limiter.enter('user-1')];
    expect(held.every((slot) => slot !== null)).toBe(true);
    const r = rig({
      invoke: (request) => (request.consentRequestId === undefined ? ASKED : OK),
      limiter,
    });

    const { out } = await runLane(r, { runId: 'm9', calls: [callOf('a', 'one@x.test')] });

    expect(r.waits).toHaveLength(0);
    expect(r.invocations).toHaveLength(1);
    expect(out.pluginCalls?.[0]).toMatchObject({
      status: PluginInvokeStatus.BLOCKED,
      errorCode: 'PLUGIN_CONSENT_UNAVAILABLE',
    });
  });

  it('a finished wait frees its slot, even when the wait fails', async () => {
    const limiter = new PlatformPauseLimiter();
    const r = rig({
      invoke: (request) => (request.consentRequestId === undefined ? ASKED : OK),
      waitFor: async () => {
        throw new Error('down');
      },
      limiter,
    });

    await runLane(r, { runId: 'm9b', calls: [callOf('a', 'one@x.test')] });

    expect(limiter.enter('user-1')).not.toBeNull();
  });
});

describe('PlatformPauseLimiter', () => {
  it('counts per user: the fourth wait of one user is refused, another user is not', () => {
    const limiter = new PlatformPauseLimiter();
    const slots = [1, 2, 3].map(() => limiter.enter('u1'));
    expect(slots.every((slot) => slot !== null)).toBe(true);
    expect(limiter.enter('u1')).toBeNull();
    expect(limiter.enter('u2')).not.toBeNull();
  });

  it('releases once: a second release does not free a second slot', () => {
    const limiter = new PlatformPauseLimiter();
    const slots = [1, 2, 3].map(() => limiter.enter('u1'));
    slots[0]?.();
    slots[0]?.();
    expect(limiter.enter('u1')).not.toBeNull();
    expect(limiter.enter('u1')).toBeNull();
  });

  it('counts per server: twenty users at once fill it, the next user is refused', () => {
    const limiter = new PlatformPauseLimiter();
    for (let user = 0; user < 20; user += 1) expect(limiter.enter(`user-${user}`)).not.toBeNull();
    expect(limiter.enter('user-extra')).toBeNull();
  });
});

describe('L1: Stop ends the wait on a card', () => {
  it('a Stop while the card waits ends the wait and the write never runs', async () => {
    const stop = new AbortController();
    const r = rig({
      invoke: (request) => (request.consentRequestId === undefined ? ASKED : OK),
      waitFor: () => new Promise<PluginConsentState>(() => {}),
    });

    const pending = runLane(r, {
      runId: 'l1a',
      calls: [callOf('a', 'one@x.test')],
      context: context({ platformCards: true, userStopSignal: stop.signal }),
    });
    await vi.waitFor(() => expect(r.waits).toHaveLength(1));
    stop.abort();
    const { out } = await pending;

    expect(r.invocations).toHaveLength(1);
    expect(out.pluginCalls?.[0]?.errorCode).toBe('PLUGIN_STOPPED');
  });

  it('a yes that arrives after the Stop runs nothing', async () => {
    const stop = new AbortController();
    const r = rig({
      invoke: (request) => (request.consentRequestId === undefined ? ASKED : OK),
      waitFor: async () => {
        stop.abort();
        return PluginConsentState.APPROVED;
      },
    });

    const { out } = await runLane(r, {
      runId: 'l1b',
      calls: [callOf('a', 'one@x.test')],
      context: context({ platformCards: true, userStopSignal: stop.signal }),
    });

    expect(r.invocations).toHaveLength(1);
    expect(out.pluginCalls?.[0]?.errorCode).toBe('PLUGIN_STOPPED');
  });
});

describe('H5: a turn that starts with outside text asks again for every change', () => {
  const first = (r: Rig) => r.invocations[0]?.tainted;

  it.each([
    ['web evidence', { researchEvidence: [{ url: 'https://x.test' }] }],
    ['an attached file', { fileContents: [{ name: 'a.txt', content: 'hi' }] }],
    ['a workspace citation', { workspaceCitations: [{ id: 'c1' }] }],
    ['a link transcript', { mediaLinkEvidence: 'transcript text' }],
    ['a file from an earlier turn', { earlierFileIds: ['f1'] }],
    [
      'an earlier answer that used a plugin',
      {
        threadMessages: [
          { role: 'ASSISTANT', content: 'done', metadata: { pluginCalls: [{ a: 1 }] } },
        ],
      },
    ],
  ])('%s: the first call is already tainted', async (_name, extra) => {
    const r = rig({});
    await runLane(r, {
      runId: 'h5',
      calls: [callOf('a', 'one@x.test')],
      context: context({ platformCards: true, ...(extra as Partial<AssembledContext>) }),
    });
    expect(first(r)).toBe(true);
  });

  it('a clean turn starts untainted, and the second call after any result is tainted', async () => {
    const r = rig({});
    await runLane(r, {
      runId: 'h5b',
      calls: [callOf('a', 'one@x.test'), callOf('b', 'two@x.test')],
    });
    expect(r.invocations.map((request) => request.tainted)).toEqual([false, true]);
  });

  it('startsTainted ignores earlier answers that used nothing outside', () => {
    expect(
      startsTainted(
        context({
          threadMessages: [{ role: 'ASSISTANT', content: 'hi', metadata: { pluginCalls: [] } }],
        } as unknown as Partial<AssembledContext>),
      ),
    ).toBe(false);
    expect(startsTainted(context())).toBe(false);
  });
});
