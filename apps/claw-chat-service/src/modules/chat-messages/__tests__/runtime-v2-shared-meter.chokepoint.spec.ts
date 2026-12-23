import type { PaygHold, PaygMeter } from '@claw/shared-entitlements';
import { PaygBillingMode, PaygSurface, QuotaWindow, TokenLedgerContext } from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import { BusinessException } from '../../../common/errors';
import { HARD_MAX_OUTPUT_TOKENS } from '../constants/execution-fast-path.constants';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { AccessControlService } from '../services/access-control.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { AssembledContext } from '../types/context.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { PaygCallOptions } from '../types/payg.types';

/**
 * One meter for web and agent (shared-meter plan M1.2 and M1.4), through the
 * REAL access-control service and the REAL chokepoint: only the network is
 * faked.
 *
 * Measured on the local stack on 2026-11-30: with the week counter over its
 * limit the web send answered 429 QUOTA_WEEKLY_EXCEEDED while a headless agent
 * run completed, because a Runtime V2 model call met no week or month gate and
 * no output ceiling.
 */
const { getEntitlements, finalizeQuota, isExposed, order } = vi.hoisted(() => ({
  getEntitlements: vi.fn(),
  finalizeQuota: vi.fn(),
  isExposed: vi.fn(),
  order: [] as string[],
}));

vi.mock('@claw/shared-entitlements', async () => {
  const actual = await vi.importActual('@claw/shared-entitlements');
  return {
    ...actual,
    EntitlementsAdapter: vi.fn(function () {
      return { getEntitlements, finalizeQuota };
    }),
  };
});
vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed, getCostClass: vi.fn(), hasPublishedPrice: vi.fn() };
  }),
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: vi.fn(() => 'Service test-token'),
  recordGet: <T>(record: Record<string, T> | undefined | null, key: string): T | undefined =>
    record ? (Object.entries(record).find(([k]) => k === key)?.[1] as T | undefined) : undefined,
}));
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as {
  httpRequest: Mock;
};

type Window = { window: QuotaWindow; limit: number | null; used: number };

const entitlements = (day: number, week = 0, month = 0): Record<string, unknown> => ({
  userId: 'user-1',
  role: 'USER',
  isAdmin: false,
  permissions: ['CHAT_USE'],
  plan: { id: 'p1', slug: 'free', name: 'Free', featureGates: {} },
  modelAccessMode: 'ALLOW_ALL',
  allowedCostClasses: [],
  allowedModels: [],
  allowedProviders: [],
  quota: {
    dailyLimit: 20_000,
    used: day,
    remaining: Math.max(0, 20_000 - day),
    unlimited: false,
    adminBypass: false,
    windows: [
      { window: QuotaWindow.DAY, limit: 20_000, used: day },
      { window: QuotaWindow.WEEK, limit: 60_000, used: week },
      { window: QuotaWindow.MONTH, limit: 200_000, used: month },
    ] satisfies Window[],
  },
});

const context = (userId = 'user-1'): AssembledContext =>
  ({
    userId,
    systemPrompt: null,
    threadMessages: [{ id: 'm1', threadId: 'thread-1', role: 'USER', content: 'hello' }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    tokenBudget: 4096,
  }) as unknown as AssembledContext;

const reply = {
  ok: true,
  status: 200,
  data: {
    choices: [{ message: { content: 'answer' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 100, completion_tokens: 40 },
  },
};

const meteredHold: PaygHold = {
  metered: true,
  maxOutputTokens: 1_000_000,
  clamped: false,
  reservationId: '11111111-1111-4111-8111-111111111111',
  heldMicroUsd: 500,
  availableAfterMicroUsd: 0,
  reason: null,
};

const stub = <T>(shape: Record<string, unknown>): T => shape as unknown as T;

const agentCall: PaygCallOptions = {
  surface: PaygSurface.CODING_AGENT,
  workflow: 'runtime-v2',
  requestId: 'run_1:turn:gen_1:call_1',
  threadId: 'thread-1',
};

const agentOptions: ExecutionOptions = {
  fastPathEnabled: false,
  applyShortResponseConstraint: false,
  maxOutputTokens: 8_000,
};

describe('a Runtime V2 model call on the shared meter', () => {
  let meter: { reserve: Mock; finalize: Mock; release: Mock };
  let manager: ChatExecutionManager;

  const sentBodies = (): Array<Record<string, unknown>> =>
    httpRequest.mock.calls
      .map((entry) => entry[0] as { url: string; body?: Record<string, unknown> })
      .filter((request) => request.url.includes('/chat/completions'))
      .map((request) => request.body ?? {});

  const sentCeiling = (): number => {
    const body = sentBodies()[0] ?? {};
    return Number(body['max_completion_tokens'] ?? body['max_tokens']);
  };

  const agentTurn = (): Promise<unknown> =>
    manager.callProvider(
      'OPENAI',
      'gpt-5',
      context(),
      Date.now(),
      false,
      undefined,
      'MANUAL_MODEL',
      agentOptions,
      TokenLedgerContext.CHAT,
      agentCall,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    order.length = 0;
    appConfigGet.mockReturnValue({
      AUTH_SERVICE_URL: 'http://auth:4001',
      INTER_SERVICE_AUTH_TOKEN: 'token',
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      ENABLE_GEMINI_FILES_API: false,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    });
    isExposed.mockResolvedValue(true);
    getEntitlements.mockResolvedValue(entitlements(0));
    finalizeQuota.mockImplementation(async () => {
      order.push('quota-record');
    });
    meter = {
      reserve: vi.fn(async (input: { requestedMaxOutputTokens: number }) => ({
        ...meteredHold,
        maxOutputTokens: input.requestedMaxOutputTokens,
      })),
      finalize: vi.fn(async () => {
        order.push('credit-finalize');
        return { settled: true, billingMode: PaygBillingMode.PAYG };
      }),
      release: vi.fn(),
    };
    manager = new ChatExecutionManager(
      stub({
        buildPromptString: vi.fn().mockReturnValue('a'.repeat(400)),
        buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      }),
      stub({}),
      stub({ setExecutionManager: vi.fn() }),
      stub({ emitProgressStage: vi.fn() }),
      stub({}),
      new AccessControlService(meter as unknown as PaygMeter),
      stub({}),
      stub<LocalModelSelectionService>({}),
    );
    httpRequest.mockImplementation(async (args: { url: string }) =>
      args.url.includes('/internal/connectors/config')
        ? { ok: true, status: 200, data: { baseUrl: 'https://api.openai.com/v1', apiKey: 'k' } }
        : reply,
    );
  });

  describe('the quota gate (M1.2)', () => {
    it.each([
      ['day', entitlements(20_000), 'QUOTA_DAILY_EXCEEDED'],
      ['week', entitlements(0, 60_001), 'QUOTA_WEEKLY_EXCEEDED'],
      ['month', entitlements(0, 0, 200_000), 'QUOTA_MONTHLY_EXCEEDED'],
    ])('refuses on the %s window before any hold or dial', async (_name, state, code) => {
      getEntitlements.mockResolvedValue(state);

      await expect(agentTurn()).rejects.toMatchObject({ code, status: 429 });

      expect(meter.reserve).not.toHaveBeenCalled();
      expect(sentBodies()).toHaveLength(0);
      expect(finalizeQuota).not.toHaveBeenCalled();
    });

    it('clamps the reply to what the tightest window has left, in the hold and on the wire', async () => {
      // 1,000 left in the week; the prompt estimate takes 100 of it.
      getEntitlements.mockResolvedValue(entitlements(0, 59_000));

      await agentTurn();

      expect(meter.reserve.mock.calls[0]?.[0]).toMatchObject({ requestedMaxOutputTokens: 900 });
      expect(sentCeiling()).toBe(900);
    });

    it('never widens the agent turn ceiling when the allowance is large', async () => {
      await agentTurn();

      expect(sentCeiling()).toBe(agentOptions.maxOutputTokens);
      expect(sentCeiling()).toBeLessThanOrEqual(HARD_MAX_OUTPUT_TOKENS);
    });

    it('counts the calls still in flight on this replica against the same headroom', async () => {
      // 1,000 left: the first call takes it all, so a second one in flight has no room.
      getEntitlements.mockResolvedValue(entitlements(19_000));
      const gate = new EventTarget();
      const held = new Promise((resolve) => {
        gate.addEventListener('open', resolve, { once: true });
      });
      httpRequest.mockImplementation(async (args: { url: string }) => {
        if (args.url.includes('/internal/connectors/config')) {
          return {
            ok: true,
            status: 200,
            data: { baseUrl: 'https://api.openai.com/v1', apiKey: 'k' },
          };
        }
        await held;
        return reply;
      });

      const first = agentTurn();
      await vi.waitFor(() => expect(sentBodies()).toHaveLength(1));
      await expect(agentTurn()).rejects.toMatchObject({ code: 'QUOTA_DAILY_EXCEEDED' });
      gate.dispatchEvent(new Event('open'));
      await first;

      // Once the first call's usage is recorded its claim is gone.
      await expect(agentTurn()).resolves.toBeDefined();
    });

    it('keeps the reason of an expired trial', async () => {
      const { EntitlementsRequestError } = await import('@claw/shared-entitlements');
      getEntitlements.mockRejectedValue(new EntitlementsRequestError(403, 'PLAN_TRIAL_EXPIRED'));

      await expect(agentTurn()).rejects.toMatchObject({ code: 'PLAN_TRIAL_EXPIRED' });
      expect(meter.reserve).not.toHaveBeenCalled();
    });

    it('calls no model when entitlements cannot be read, as a web send would not', async () => {
      getEntitlements.mockRejectedValue(new Error('auth down'));

      await expect(agentTurn()).rejects.toBeInstanceOf(BusinessException);
      expect(sentBodies()).toHaveLength(0);
    });

    it('leaves an ordinary web chat call to the web gate it already passed', async () => {
      getEntitlements.mockResolvedValue(entitlements(0, 60_001));

      await expect(
        manager.callProvider('OPENAI', 'gpt-5', context(), Date.now(), false),
      ).resolves.toBeDefined();
    });
  });

  describe('a paid call of a file try (ADR-319)', () => {
    const callAs = (paygCall: PaygCallOptions): Promise<unknown> =>
      manager.callProvider(
        'OPENAI',
        'gpt-5',
        context(),
        Date.now(),
        false,
        undefined,
        'AUTO',
        agentOptions,
        TokenLedgerContext.FILE_GENERATION,
        paygCall,
      );
    const fileCall = (requestId: string): PaygCallOptions => ({
      surface: PaygSurface.FILE_GENERATION,
      workflow: 'file-writer',
      requestId,
      threadId: 'thread-1',
    });

    it('returns only once its charge is saved, so a refund asked for next finds it', async () => {
      const gate = new EventTarget();
      const saved = new Promise((resolve) => {
        gate.addEventListener('open', resolve, { once: true });
      });
      finalizeQuota.mockImplementation(async () => {
        await saved;
        order.push('quota-record');
      });

      const call = callAs(fileCall('filetry:m1:0:w.0.abc')).then(() => order.push('returned'));
      await vi.waitFor(() => expect(finalizeQuota).toHaveBeenCalledTimes(1));
      gate.dispatchEvent(new Event('open'));
      await call;

      expect(order).toEqual(['credit-finalize', 'quota-record', 'returned']);
    });

    it('still returns the answer when the charge cannot be saved', async () => {
      finalizeQuota.mockRejectedValue(new Error('auth down'));

      await expect(callAs(fileCall('filetry:m1:0:w.0.abc'))).resolves.toMatchObject({
        content: 'answer',
      });
    });
  });

  describe('one usage row per metered call (M1.4)', () => {
    const recorded = (): Record<string, unknown> =>
      (finalizeQuota.mock.calls[0]?.[0] ?? {}) as Record<string, unknown>;

    it('settles the credit first, then names the settled hold on the quota record', async () => {
      await agentTurn();

      expect(order).toEqual(['credit-finalize', 'quota-record']);
      expect(recorded()).toMatchObject({
        inputTokens: 100,
        outputTokens: 40,
        settledReservationIds: [meteredHold.reservationId],
      });
    });

    it.each([
      ['the credit finalize failed', undefined],
      ['another call settled the shared hold', { settled: false, billingMode: 'UNKNOWN' }],
    ])('names no hold when %s, so the call keeps its row', async (_name, outcome) => {
      meter.finalize.mockResolvedValue(outcome);

      await agentTurn();

      expect(finalizeQuota).toHaveBeenCalledTimes(1);
      expect(recorded()).not.toHaveProperty('settledReservationIds');
    });

    it('names no hold for an unmetered call', async () => {
      meter.reserve.mockResolvedValue({ ...meteredHold, metered: false, reservationId: null });
      meter.finalize.mockImplementation(async () => {
        order.push('credit-finalize');
      });

      await agentTurn();

      expect(finalizeQuota).toHaveBeenCalledTimes(1);
      expect(recorded()).not.toHaveProperty('settledReservationIds');
    });

    it('still counts the tokens when the credit finalize throws', async () => {
      meter.finalize.mockRejectedValue(new Error('auth down'));

      await expect(agentTurn()).rejects.toThrow('auth down');

      expect(finalizeQuota).toHaveBeenCalledTimes(1);
      expect(recorded()).not.toHaveProperty('settledReservationIds');
    });
  });
});
