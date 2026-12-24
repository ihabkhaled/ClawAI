import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import type { PluginConsentPort } from '../clients/plugin-consent.port';
import type { PluginInvokePort } from '../clients/plugin-invoke.port';
import { PluginConsentState } from '../enums/plugin-consent-state.enum';
import { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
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

// N4 (chat half): a change whose result is NOT KNOWN is never reported to the model as "did not run".
// N6 (wording): a lane that lost a shared card whose sibling made the change is never told "not approved".
// Real loop manager, fake plugin-service ports; the model's text is read from the tool turn of the next round.

const INSTALL = '22222222-2222-4222-8222-222222222222';
const REQUEST = '33333333-3333-4333-8333-333333333333';
const tool = (riskLevel: 'READ' | 'WRITE'): ResolvedPluginTool => ({
  nativeName: `plugin_shop_${riskLevel.toLowerCase()}`,
  installId: INSTALL,
  pluginSlug: 'shop',
  toolName: riskLevel.toLowerCase(),
  title: 'Shop',
  description: 'Shop tool.',
  inputSchema: { type: 'object' },
  riskLevel,
});
const CARD = {
  requestId: REQUEST,
  expiresAt: new Date(Date.now() + 120_000).toISOString(),
  argsPreview: '{"item":"x"}',
  options: { allowChat: true, always: true, alwaysNeedsConfirmation: false },
};
const ASKED: PluginInvokeResult = {
  status: PluginInvokeStatus.CONSENT_REQUIRED,
  truncated: false,
  durationMs: 2,
  callId: 'chat-abc-123456',
  consent: CARD,
};
const error = (errorCode: string): PluginInvokeResult => ({
  status: PluginInvokeStatus.ERROR,
  truncated: false,
  durationMs: 4,
  errorCode,
});

const callOf = (risk: 'READ' | 'WRITE'): NormalizedToolCall => ({
  callId: 'c1',
  nativeName: tool(risk).nativeName,
  toolName: tool(risk).nativeName,
  toolVersion: '1',
  operation: 'call',
  targetId: INSTALL,
  arguments: { item: 'x' },
});

async function run(options: {
  risk: 'READ' | 'WRITE';
  invoke: (request: PluginInvokeRequest) => PluginInvokeResult | Promise<PluginInvokeResult>;
  wait?: () => Promise<PluginConsentState>;
}) {
  const plugins: PluginInvokePort = {
    resolve: vi.fn(async () => ({
      tools: [tool(options.risk)],
      systemBlock: '',
      limits: { maxRounds: 3, maxCallsPerTurn: 6, timeoutMs: 30_000 },
      notices: [],
    })),
    invoke: vi.fn(async (request: PluginInvokeRequest) => options.invoke(request)),
  };
  const consent: PluginConsentPort = {
    wait: vi.fn(async () => (options.wait ?? (async () => PluginConsentState.APPROVED))()),
  };
  const loop = new PluginToolLoopManager(plugins, consent, {
    emitPluginConsentRequested: vi.fn(),
    emitPluginConsentResolved: vi.fn(),
  } as never);
  const queue = [
    {
      content: '',
      provider: 'p',
      model: 'm',
      toolCalls: [callOf(options.risk)],
    } as unknown as LlmResponse,
    { content: 'final', provider: 'p', model: 'm' } as unknown as LlmResponse,
  ];
  const rounds: PluginModelRound[] = [];
  const out = await loop.run({
    context: {
      userId: 'user-1',
      systemPrompt: null,
      threadMessages: [],
      memories: [],
      contextPackItems: [],
      fileContents: [],
      workspaceCitations: [],
      platformSurface: ChatSurface.COMPARE,
      platformCards: true,
      pluginRefs: [{ installId: INSTALL, label: 'Shop' }],
    } as unknown as AssembledContext,
    executionOptions: undefined,
    callModel: vi.fn(async (round: PluginModelRound) => {
      rounds.push(round);
      return queue.shift() ?? ({ content: 'x' } as LlmResponse);
    }),
    threadId: 'thread-1',
    messageId: 'msg-1',
    runId: 'run-1',
  });
  const seen = rounds[1]?.context.toolTurns?.[0]?.results[0]?.content ?? '';
  return { out, seen };
}

beforeEach(() => {
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
});

describe('N4: a result that is not known is never "did not run"', () => {
  const NOT_KNOWN = /not known/i;

  it('plugin-service answering RUN_OUTCOME_UNKNOWN: not known, may have happened, check, never repeat', async () => {
    const { seen } = await run({
      risk: 'WRITE',
      invoke: () => error('PLUGIN_RUN_OUTCOME_UNKNOWN'),
    });

    expect(seen).toMatch(NOT_KNOWN);
    expect(seen).toMatch(/may (or may not )?have happened/i);
    expect(seen).toMatch(/check/i);
    expect(seen).toMatch(/platform/i);
    expect(seen).toMatch(/do not repeat/i);
    expect(seen).not.toMatch(/did not run/i);
  });

  it('a cut connection or a timeout on a change (the call threw): the same words, and the stored code says so', async () => {
    const { seen, out } = await run({
      risk: 'WRITE',
      invoke: () => {
        throw new Error('socket hang up');
      },
    });

    expect(seen).toMatch(NOT_KNOWN);
    expect(seen).toMatch(/do not repeat/i);
    expect(seen).not.toMatch(/did not run/i);
    expect(out.pluginCalls?.[0]?.errorCode).toBe('PLUGIN_RUN_OUTCOME_UNKNOWN');
  });

  it.each(['PLUGIN_TOOL_TIMED_OUT', 'PLUGIN_CALL_ABORTED', 'PLUGIN_RESULT_TOO_LARGE'])(
    'an older plugin-service answering %s for a change is told the same way',
    async (code) => {
      const { seen } = await run({ risk: 'WRITE', invoke: () => error(code) });

      expect(seen).toMatch(NOT_KNOWN);
      expect(seen).not.toMatch(/did not run/i);
    },
  );

  it('a READ keeps its codes and its words: it changed nothing, so "did not run" is true', async () => {
    const thrown = await run({
      risk: 'READ',
      invoke: () => {
        throw new Error('socket hang up');
      },
    });
    const timedOut = await run({ risk: 'READ', invoke: () => error('PLUGIN_TOOL_TIMED_OUT') });

    expect(thrown.seen).toMatch(/did not run \(PLUGIN_SERVICE_UNAVAILABLE\)/);
    expect(timedOut.seen).toMatch(/did not run \(PLUGIN_TOOL_TIMED_OUT\)/);
  });

  it('a change answered by a 5xx with no code (F4) is not known: it may have been made after the send', async () => {
    const { seen } = await run({ risk: 'WRITE', invoke: () => error('PLUGIN_SERVICE_ERROR') });

    expect(seen).toMatch(NOT_KNOWN);
    expect(seen).toMatch(/do not repeat/i);
    expect(seen).not.toMatch(/did not run/i);
  });

  it('the same answer for a READ is still "did not run": a read changed nothing', async () => {
    const { seen } = await run({ risk: 'READ', invoke: () => error('PLUGIN_SERVICE_ERROR') });

    expect(seen).toMatch(/did not run \(PLUGIN_SERVICE_ERROR\)/);
  });

  it('a change the service refused with a 4xx and no code did not run: that proves it never left', async () => {
    const { seen } = await run({ risk: 'WRITE', invoke: () => error('PLUGIN_SERVICE_REFUSED') });

    expect(seen).toMatch(/did not run \(PLUGIN_SERVICE_REFUSED\)/);
  });

  it('a change that failed for a known reason still says it did not run', async () => {
    const { seen } = await run({ risk: 'WRITE', invoke: () => error('PLUGIN_TOOL_FAILED') });

    expect(seen).toMatch(/did not run \(PLUGIN_TOOL_FAILED\)/);
  });
});

describe('N6: a lane that lost a shared card is not told "not approved"', () => {
  const writeThenAnswer = (answer: PluginConsentState, resumed?: PluginInvokeResult) =>
    run({
      risk: 'WRITE',
      invoke: (request) =>
        request.consentRequestId === undefined
          ? ASKED
          : (resumed ?? { ...ASKED, consent: undefined }),
      wait: async () => answer,
    });

  it('the approval was already spent by the lane that made the change (CONSUMED)', async () => {
    const { seen, out } = await writeThenAnswer(PluginConsentState.CONSUMED);

    expect(seen).toMatch(/approved/i);
    expect(seen).toMatch(/another answer|same request/i);
    expect(seen).toMatch(/do not repeat/i);
    expect(seen).not.toMatch(/has not approved|not approved|did not answer/i);
    expect(out.pluginCalls?.[0]?.errorCode).toBe('PLUGIN_CONSENT_USED');
  });

  it('the resumed call finds the approval spent (consent asked again after a yes)', async () => {
    const { seen } = await writeThenAnswer(PluginConsentState.APPROVED, ASKED);

    expect(seen).toMatch(/approved/i);
    expect(seen).not.toMatch(/has not approved|not approved/i);
    expect(seen).toMatch(/do not repeat/i);
  });

  it('a deny still says declined, and a lapse still says no answer in time', async () => {
    const denied = await writeThenAnswer(PluginConsentState.DENIED);
    const expired = await writeThenAnswer(PluginConsentState.EXPIRED);

    expect(denied.seen).toMatch(/declined/i);
    expect(expired.seen).toMatch(/did not answer/i);
  });

  it('a wait that failed is not reported as a spent approval', async () => {
    const { seen } = await run({
      risk: 'WRITE',
      invoke: (request) => (request.consentRequestId === undefined ? ASKED : error('x')),
      wait: async () => {
        throw new Error('down');
      },
    });

    expect(seen).toMatch(/did not answer/i);
    expect(seen).not.toMatch(/already used/i);
  });
});
