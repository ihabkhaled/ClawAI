// ADR-250: a Highlight Studio pick may be generated with `settlement: 'CALLER'`. chat then takes
// the hold and charges nothing: the caller, which knows whether the reply is usable, says CHARGE or
// RELEASE. Also: a Gemini model that thinks by default is asked to think less for these picks,
// because its hidden thinking shares the output cap and cut every judge reply short.

import { PaygSurface } from '@claw/shared-types';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { internalGenerateSchema } from '../dto/internal-generate.dto';
import { internalGenerateSettleSchema } from '../dto/internal-generate-settle.dto';
import { InternalGenerateSettlement } from '../enums/internal-generate-settlement.enum';
import { InternalGenerateSettlementVerdict } from '../enums/internal-generate-settlement-verdict.enum';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { InternalGenerateArgs } from '../types/internal-generate.types';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  httpStream: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
  recordGet: <T>(record: Record<string, T> | undefined | null, key: string): T | undefined =>
    !record ? undefined : Object.entries(record).find(([k]) => k === key)?.[1],
  buildFileDeliveryEntries: vi.fn().mockReturnValue([]),
}));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      OLLAMA_SERVICE_URL: 'http://ollama:4008',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      AUTH_SERVICE_URL: 'http://auth:4001',
    }),
  },
}));

const RESERVATION = '5f0c6a1e-6a55-4c8e-8f0a-3f2c1a9d0e11';

const BODY = {
  userId: 'user-1',
  requestId: 'hlm:job1:model:0:batch:0:0',
  surface: PaygSurface.HIGHLIGHT_MODELS,
  provider: 'GEMINI',
  model: 'models/gemini-3-flash-preview',
  systemPrompt: 'judge',
  userPrompt: 'candidates',
  maxTokens: 4096,
  settlement: InternalGenerateSettlement.CALLER,
};

const OPENAI_REPLY = {
  choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 3000, completion_tokens: 20, total_tokens: 6952 },
};

let access: ReturnType<typeof createFakePaygAccessControl> & {
  assertCanUseHighlightPick: Mock;
  assertCanUsePlatformHighlightPick?: Mock;
};
let manager: ChatExecutionManager;
let sent: Array<Record<string, unknown>>;

const args = (overrides: Partial<InternalGenerateArgs> = {}): InternalGenerateArgs => ({
  ...BODY,
  ...overrides,
});

function provider(reply: unknown, status = 200): void {
  httpRequest.mockImplementation(
    async (options: { url: string; body?: Record<string, unknown> }) => {
      if (options.url.startsWith('http://connector')) {
        return { ok: true, status: 200, data: { baseUrl: 'https://g.test/openai', apiKey: 'k' } };
      }
      sent.push(options.body ?? {});
      return { ok: status === 200, status, data: reply };
    },
  );
}

function build(options: Parameters<typeof createFakePaygAccessControl>[0] = {}): void {
  access = {
    ...createFakePaygAccessControl({ reservationId: RESERVATION, ...options }),
    assertCanUseHighlightPick: vi.fn().mockResolvedValue(undefined),
  };
  manager = new ChatExecutionManager(
    {} as unknown as ContextAssemblyManager,
    {} as unknown as QualityCheckManager,
    { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
    { emitProgressStage: vi.fn(), emitError: vi.fn() } as unknown as ChatStreamService,
    {} as unknown as SearchFirstManager,
    access as unknown as AccessControlService,
    {} as unknown as GeminiFilesApiManager,
    {} as unknown as LocalModelSelectionService,
  );
}

beforeEach(() => {
  sent = [];
  httpRequest.mockReset();
  build();
});

describe('internalGenerateSchema: settlement', () => {
  const accepts = (body: unknown): boolean => internalGenerateSchema.safeParse(body).success;

  it('takes CALLER from Highlight picks only, and never with platformPaid', () => {
    expect(accepts(BODY)).toBe(true);
    expect(accepts({ ...BODY, settlement: undefined })).toBe(true);
    expect(accepts({ ...BODY, settlement: 'NONE' })).toBe(false);
    expect(accepts({ ...BODY, surface: PaygSurface.LIVE_ENHANCE })).toBe(false);
    expect(accepts({ ...BODY, surface: PaygSurface.WORKSPACE_ACTION })).toBe(false);
    expect(accepts({ ...BODY, platformPaid: true })).toBe(false);
  });
});

describe('a caller-settled pick', () => {
  it('holds, charges nothing, counts no quota and hands the hold back to the caller', async () => {
    provider(OPENAI_REPLY);

    const response = await manager.generateOnce(args());

    expect(access.reserveCredit).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit).not.toHaveBeenCalled();
    expect(access.releaseCredit).not.toHaveBeenCalled();
    expect(access.recordUsage).not.toHaveBeenCalled();
    expect(response).not.toHaveProperty('costMicroUsd');
    expect(response.settlement).toEqual({
      reservationId: RESERVATION,
      usage: {
        promptTokens: 3000,
        completionTokens: 20,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
      },
      toolCalls: 0,
    });
  });

  it('names the thinking tokens the provider billed and left out', async () => {
    provider(OPENAI_REPLY);

    const response = await manager.generateOnce(args());

    // 6952 total, 3000 prompt and 20 visible.
    expect(response.unreportedOutputTokens).toBe(3932);
  });

  it('settles an unmetered call with no reservation, and still counts nothing yet', async () => {
    build({ metered: false });
    provider(OPENAI_REPLY);

    const response = await manager.generateOnce(args());

    expect(response.settlement?.reservationId).toBeNull();
    expect(access.recordUsage).not.toHaveBeenCalled();
  });

  it.each([
    ['an empty answer', { choices: [] }, 200],
    ['a provider failure', { error: { message: 'x' } }, 500],
  ])('gives the hold back itself after %s', async (_label, reply, status) => {
    provider(reply, status);

    await expect(manager.generateOnce(args())).rejects.toThrow();

    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit).not.toHaveBeenCalled();
  });

  it('a call that did not ask for it is settled inside generate, as before', async () => {
    provider(OPENAI_REPLY);

    const response = await manager.generateOnce(args({ settlement: undefined }));

    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(response).not.toHaveProperty('settlement');
  });
});

describe('settleCallerGenerate', () => {
  const ticket = {
    reservationId: RESERVATION,
    usage: { promptTokens: 3000, completionTokens: 20, cachedPromptTokens: 0, reasoningTokens: 0 },
    toolCalls: 0,
  };
  const body = {
    userId: 'user-1',
    requestId: BODY.requestId,
    surface: PaygSurface.HIGHLIGHT_MODELS,
    provider: 'GEMINI',
    model: BODY.model,
    settlement: ticket,
  };
  const charge = { ...body, verdict: InternalGenerateSettlementVerdict.CHARGE };
  const release = { ...body, verdict: InternalGenerateSettlementVerdict.RELEASE };

  it('CHARGE finalizes the named hold on its usage and counts the tokens once', async () => {
    access.finalizeCredit.mockResolvedValue({
      settled: true,
      billingMode: 'PAYG',
      settledCostMicroUsd: 42,
    });

    await expect(manager.settleCallerGenerate(charge)).resolves.toEqual({
      settled: true,
      costMicroUsd: 42,
    });

    expect(access.finalizeCredit).toHaveBeenCalledWith(
      expect.objectContaining({ metered: true, reservationId: RESERVATION }),
      ticket.usage,
      { toolCalls: 0 },
    );
    expect(access.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        inputTokens: 3000,
        outputTokens: 20,
        settledReservationIds: [RESERVATION],
      }),
    );
  });

  it('a repeated CHARGE counts no tokens again', async () => {
    access.finalizeCredit.mockResolvedValue({ settled: false, billingMode: 'UNKNOWN' });

    await expect(manager.settleCallerGenerate(charge)).resolves.toEqual({ settled: false });

    expect(access.recordUsage).not.toHaveBeenCalled();
  });

  it('a CHARGE auth did not answer is a 503 the caller asks again', async () => {
    access.finalizeCredit.mockResolvedValue(undefined);

    await expect(manager.settleCallerGenerate(charge)).rejects.toMatchObject({
      code: 'SETTLEMENT_UNCONFIRMED',
      status: 503,
    });
    expect(access.recordUsage).not.toHaveBeenCalled();
  });

  it('RELEASE gives the hold back and counts nothing', async () => {
    await expect(manager.settleCallerGenerate(release)).resolves.toEqual({ settled: false });

    expect(access.releaseCredit).toHaveBeenCalledWith(
      expect.objectContaining({ reservationId: RESERVATION }),
      'PROVIDER_ERROR',
    );
    expect(access.finalizeCredit).not.toHaveBeenCalled();
    expect(access.recordUsage).not.toHaveBeenCalled();
  });

  it.each([
    ['CHARGE', charge, 1],
    ['RELEASE', release, 0],
  ])('an unmetered %s moves no money', async (_label, request, counted) => {
    await manager.settleCallerGenerate({
      ...request,
      settlement: { ...ticket, reservationId: null },
    });

    expect(access.finalizeCredit).not.toHaveBeenCalled();
    expect(access.releaseCredit).not.toHaveBeenCalled();
    expect(access.recordUsage).toHaveBeenCalledTimes(counted);
  });

  it.each([
    ['another surface', { surface: PaygSurface.CHAT }],
    ['an unknown verdict', { verdict: 'REFUND' }],
    ['a stated price', { settlement: { ...ticket, fixedCostMicroUsd: 1 } }],
    ['a reservation that is no id', { settlement: { ...ticket, reservationId: '../x' } }],
    ['negative usage', { settlement: { ...ticket, usage: { ...ticket.usage, promptTokens: -1 } } }],
    ['an extra field', { amountMicroUsd: 1 }],
  ])('the schema refuses %s', (_label, overrides) => {
    expect(internalGenerateSettleSchema.safeParse(charge).success).toBe(true);
    expect(internalGenerateSettleSchema.safeParse({ ...charge, ...overrides }).success).toBe(false);
  });
});

describe('Gemini thinking on a Highlight pick', () => {
  it.each([
    ['models/gemini-3-flash-preview', 'minimal'],
    ['gemini-3.5-flash', 'minimal'],
    ['models/gemini-3.6-flash', 'minimal'],
    ['models/gemini-3.7-flash', 'low'],
    ['models/gemini-3.8-flash', 'low'],
    ['gemini-3.5-flash-lite', undefined],
    ['gemini-3.1-pro-preview', 'low'],
    ['models/gemini-2.5-pro', 'low'],
    ['models/gemini-2.5-flash', 'none'],
    ['gemini-2.5-flash-lite', undefined],
    ['gemini-3.1-flash-lite', undefined],
    ['gemini-1.5-flash', undefined],
  ])('%s is asked for reasoning_effort %s', async (model, effort) => {
    provider(OPENAI_REPLY);

    await manager.generateOnce(args({ model }));

    expect(sent[0]?.['reasoning_effort']).toBe(effort);
  });

  it('leaves a pick that asks to think, and every other provider and surface, alone', async () => {
    provider(OPENAI_REPLY);

    await manager.generateOnce(args({ thinking: true }));
    await manager.generateOnce(args({ provider: 'OPENROUTER' }));
    await manager.generateOnce(
      args({ surface: PaygSurface.THREADS, settlement: undefined, threadJobBudgetId: 'b' }),
    );

    expect(sent.map((body) => body['reasoning_effort'])).toEqual([undefined, undefined, undefined]);
  });
});

describe('a platform-paid pick (ClawAI pays: the thinking tokens are its cost)', () => {
  it('names the thinking tokens the provider billed, so the platform ledger counts them', async () => {
    build({ metered: false });
    access.assertCanUsePlatformHighlightPick = vi.fn().mockResolvedValue(undefined);
    provider(OPENAI_REPLY);

    const response = await manager.generateOnce(
      args({ settlement: undefined, platformPaid: true }),
    );

    expect(response.platformPaid).toBe(true);
    expect(response.outputTokens).toBe(20);
    expect(response.unreportedOutputTokens).toBe(3932);
    expect(access.reserveCredit).not.toHaveBeenCalled();
  });
});

describe('room for a Pro model, which cannot turn thinking off', () => {
  const PRO = 'gemini-3.1-pro-preview';

  it('adds the room above the answer budget, and holds only the answer budget', async () => {
    provider(OPENAI_REPLY);

    await manager.generateOnce(args({ model: PRO, maxTokens: 1536 }));

    expect(sent[0]?.['max_tokens']).toBe(1536 + 2048);
    expect(access.reserveCredit).toHaveBeenCalledWith(
      expect.objectContaining({ requestedMaxOutputTokens: 1536 }),
    );
  });

  it('charges the usage the provider reported: the hidden thinking is never billed', async () => {
    provider(OPENAI_REPLY);

    const response = await manager.generateOnce(args({ model: PRO, maxTokens: 1536 }));

    expect(response.settlement?.usage).toEqual({
      promptTokens: 3000,
      completionTokens: 20,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    });
  });

  it('never bills more answer than the budget: what the room let through is the platform’s', async () => {
    provider({
      choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 3000, completion_tokens: 2000, total_tokens: 5400 },
    });

    const response = await manager.generateOnce(args({ model: PRO, maxTokens: 1536 }));

    expect(response.settlement?.usage.completionTokens).toBe(1536);
    // 400 hidden and the 464 above the budget: still counted once for whoever pays the provider.
    expect(response.outputTokens).toBe(1536);
    expect(response.unreportedOutputTokens).toBe(400 + 464);
  });

  it('adds nothing to an answer cut to fit the balance', async () => {
    build({ clamped: true, maxOutputTokens: 500 });
    provider(OPENAI_REPLY);

    await manager.generateOnce(args({ model: PRO, maxTokens: 1536 }));

    expect(sent[0]?.['max_tokens']).toBe(500);
  });

  it.each([
    ['a Flash model', { model: 'gemini-3-flash-preview' }],
    ['another provider', { provider: 'OPENROUTER', model: PRO }],
    [
      'another surface',
      {
        model: PRO,
        surface: PaygSurface.THREADS,
        settlement: undefined,
        threadJobBudgetId: 'b',
      },
    ],
  ])('adds nothing for %s', async (_label, overrides) => {
    provider(OPENAI_REPLY);

    await manager.generateOnce(args({ maxTokens: 1536, ...overrides }));

    expect(sent[0]?.['max_tokens']).toBe(1536);
  });
});
