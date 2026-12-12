import { HttpStatus } from '@nestjs/common';
import { type Mock, vi } from 'vitest';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { AssembledContext } from '../types/context.types';
import type { MessageRoutedData } from '../types/execution.types';
import type { CreditGuardWallet } from '../types/credit-fallback.types';
import { BusinessException } from '../../../common/errors';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../clients/provider-credit-headroom.client', () => ({
  ProviderCreditHeadroomClient: vi.fn(function () {
    return { affordableOutputTokens: vi.fn().mockResolvedValue(undefined) };
  }),
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  httpStream: vi.fn(),
  buildInterServiceAuthHeader: vi.fn(() => 'Service test-token'),
  recordGet: <T>(record: Record<string, T> | undefined | null, key: string): T | undefined =>
    !record ? undefined : (Object.entries(record).find(([k]) => k === key)?.[1] as T | undefined),
}));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as {
  httpRequest: Mock;
};
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const PROVIDER_DOWN = { ok: false, status: 503, data: { error: { message: 'overloaded' } } };
const cloudOk = {
  ok: true,
  status: 200,
  data: {
    choices: [{ message: { content: 'answer' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  },
};
// OLLAMA (an included provider) answers in the native Ollama chat shape.
const ollamaOk = {
  ok: true,
  status: 200,
  data: {
    message: { content: 'answer' },
    done: true,
    done_reason: 'stop',
    prompt_eval_count: 10,
    eval_count: 5,
  },
};
const connectorConfig = {
  ok: true,
  status: 200,
  data: { baseUrl: 'https://api.example.com/v1', apiKey: 'k' },
};

const PROMPT =
  'Please give a detailed, step by step comparison of three database indexing strategies, with trade-offs for write-heavy workloads.';

const makeContext = (): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [{ id: 'm1', threadId: 'thread-1', role: 'USER', content: PROMPT }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
  }) as unknown as AssembledContext;

function build(access: ReturnType<typeof createFakePaygAccessControl>): ChatExecutionManager {
  return new ChatExecutionManager(
    {
      buildPromptString: vi.fn().mockReturnValue('a prompt'),
      buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
    } as unknown as ContextAssemblyManager,
    {
      checkResponseQuality: vi.fn().mockReturnValue({ score: 0.9, reasons: [] }),
      shouldReRoute: vi.fn().mockReturnValue({ shouldReRoute: false }),
    } as unknown as QualityCheckManager,
    {
      setExecutionManager: vi.fn(),
      shouldActivate: vi.fn().mockReturnValue(false),
    } as unknown as JudgeRefereeManager,
    new Proxy(
      {},
      {
        get: (_target, property) =>
          property === 'startResponseProgressHeartbeat' ? () => () => {} : vi.fn(),
      },
    ) as unknown as ChatStreamService,
    {
      run: vi.fn().mockImplementation(async (_q: string, ctx: unknown) => ({
        context: ctx,
        outcome: { applied: false, results: [], runId: null, warning: null },
      })),
    } as unknown as SearchFirstManager,
    access as unknown as AccessControlService,
    { uploadFile: vi.fn(), getCachedOrUpload: vi.fn() } as unknown as GeminiFilesApiManager,
  );
}

const queueProvider = (...responses: unknown[]): void => {
  const queue = [...responses];
  httpRequest.mockImplementation(async (args: { url: string }) =>
    args.url.includes('/internal/connectors/config') ? connectorConfig : queue.shift(),
  );
};

const providerCalls = (): number =>
  httpRequest.mock.calls.filter(
    (call) => !(call[0] as { url: string }).url.includes('/internal/connectors/config'),
  ).length;

const autoPayload = (chain: Array<{ provider: string; model: string }>): MessageRoutedData =>
  ({
    messageId: 'msg-1',
    threadId: 'thread-1',
    selectedProvider: 'OPENAI',
    selectedModel: 'gpt-4.1',
    routingMode: 'AUTO',
    fallbackChain: chain,
  }) as unknown as MessageRoutedData;

const FREE_MODEL = { provider: 'OLLAMA', model: 'gpt-oss:120b' };
const OTHER_PAID = { provider: 'ANTHROPIC', model: 'claude-sonnet-5' };
const WITH_FREE = [FREE_MODEL];
const PAID_ONLY = [OTHER_PAID];

// An allowance of 0 and $1 of purchased credit: a paid model would reach the credit.
const CEILING = 200_000; // sent by auth in the wallet (ADR-296); a fixture here, not a default
const SPENDS_CREDIT = {
  grantAvailableMicroUsd: 0,
  purchasedMicroUsd: 1_000_000,
  turnCeilingMicroUsd: CEILING,
};
// The plan allowance still covers the turn.
const ALLOWANCE_COVERS = {
  grantAvailableMicroUsd: 5_000_000,
  purchasedMicroUsd: 1_000_000,
  turnCeilingMicroUsd: CEILING,
};
const NO_PURCHASED = {
  grantAvailableMicroUsd: 0,
  purchasedMicroUsd: 0,
  turnCeilingMicroUsd: CEILING,
};
// An older auth-service sends no ceiling: the guard must not fire.
const NO_CEILING = { grantAvailableMicroUsd: 0, purchasedMicroUsd: 1_000_000 };

type Wallet = CreditGuardWallet | null;

const withFacts = (
  access: ReturnType<typeof createFakePaygAccessControl>,
  mode: 'ASK' | 'FALLBACK' | 'STOP' | undefined,
  wallet: Wallet | 'THROWS',
) => {
  const factsFor = vi.fn(async () => {
    if (wallet === 'THROWS') {
      throw new Error('entitlements down');
    }
    return { mode: mode ?? 'FALLBACK', wallet };
  });
  (access as unknown as { creditGuardFactsFor: Mock }).creditGuardFactsFor = factsFor;
  return factsFor;
};

const reserved = (access: ReturnType<typeof createFakePaygAccessControl>): string[] =>
  access.reserveCredit.mock.calls.map((call) => (call[0] as { provider: string }).provider);

describe('AUTO credit guard: plan allowance first, purchased credit last (ADR-161 amendment)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ProviderCircuitBreakerManager.resetAll();
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      ENABLE_GEMINI_FILES_API: false,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    });
  });

  describe('would spend purchased credit and an included model can answer', () => {
    it('ASK: the included model answers, the paid model is never reserved, the notice links the setting', async () => {
      const access = createFakePaygAccessControl();
      withFacts(access, 'ASK', SPENDS_CREDIT);
      queueProvider(ollamaOk);
      const response = await build(access).execute(autoPayload(WITH_FREE), makeContext());
      expect(response.provider).toBe('OLLAMA');
      expect(response.creditFallback).toEqual({
        originalProvider: 'OPENAI',
        originalModel: 'gpt-4.1',
        reason: 'WOULD_SPEND_CREDIT',
        mode: 'ASK',
      });
      expect(reserved(access)).toEqual(['OLLAMA']);
    });

    it('FALLBACK (Auto-free): the same swap with the small notice', async () => {
      const access = createFakePaygAccessControl();
      withFacts(access, 'FALLBACK', SPENDS_CREDIT);
      queueProvider(ollamaOk);
      const response = await build(access).execute(autoPayload(WITH_FREE), makeContext());
      expect(response.provider).toBe('OLLAMA');
      expect(response.creditFallback?.reason).toBe('WOULD_SPEND_CREDIT');
      expect(response.creditFallback?.mode).toBe('FALLBACK');
      expect(reserved(access)).toEqual(['OLLAMA']);
    });

    it('an absent setting reads as FALLBACK', async () => {
      const access = createFakePaygAccessControl();
      withFacts(access, undefined, SPENDS_CREDIT);
      queueProvider(ollamaOk);
      const response = await build(access).execute(autoPayload(WITH_FREE), makeContext());
      expect(response.provider).toBe('OLLAMA');
      expect(response.creditFallback?.mode).toBe('FALLBACK');
    });

    it('STOP: the turn ends with the credit refusal (402); nothing is reserved or dialled', async () => {
      const access = createFakePaygAccessControl();
      withFacts(access, 'STOP', SPENDS_CREDIT);
      queueProvider(ollamaOk);
      const error = await build(access)
        .execute(autoPayload(WITH_FREE), makeContext())
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(BusinessException);
      expect((error as BusinessException).getStatus()).toBe(HttpStatus.PAYMENT_REQUIRED);
      expect((error as BusinessException).code).toBe('PAYG_CREDIT_EXHAUSTED');
      expect(access.reserveCredit).not.toHaveBeenCalled();
      expect(providerCalls()).toBe(0);
    });

    it('every paid model before the included one is set aside, not only the first', async () => {
      const access = createFakePaygAccessControl();
      withFacts(access, 'ASK', SPENDS_CREDIT);
      queueProvider(ollamaOk);
      const response = await build(access).execute(
        autoPayload([OTHER_PAID, FREE_MODEL]),
        makeContext(),
      );
      expect(response.provider).toBe('OLLAMA');
      expect(reserved(access)).toEqual(['OLLAMA']);
    });
  });

  describe('allowed paths: the paid model runs as before', () => {
    it.each(['ASK', 'FALLBACK', 'STOP'] as const)(
      '%s: the plan allowance covers the turn, so the paid model answers and no notice is added',
      async (mode) => {
        const access = createFakePaygAccessControl();
        withFacts(access, mode, ALLOWANCE_COVERS);
        queueProvider(cloudOk);
        const response = await build(access).execute(autoPayload(WITH_FREE), makeContext());
        expect(response.provider).toBe('OPENAI');
        expect(response.creditFallback).toBeUndefined();
        expect(reserved(access)).toEqual(['OPENAI']);
      },
    );

    it.each(['ASK', 'FALLBACK', 'STOP'] as const)(
      '%s: with no purchased credit there is none to spend, so the paid model answers',
      async (mode) => {
        const access = createFakePaygAccessControl();
        withFacts(access, mode, NO_PURCHASED);
        queueProvider(cloudOk);
        const response = await build(access).execute(autoPayload(WITH_FREE), makeContext());
        expect(response.provider).toBe('OPENAI');
        expect(response.creditFallback).toBeUndefined();
      },
    );

    it('an included first pick never reads the wallet at all', async () => {
      const access = createFakePaygAccessControl();
      const factsFor = withFacts(access, 'STOP', SPENDS_CREDIT);
      queueProvider(ollamaOk);
      const payload = {
        ...autoPayload([OTHER_PAID]),
        selectedProvider: 'OLLAMA',
        selectedModel: 'gpt-oss:120b',
      } as MessageRoutedData;
      const response = await build(access).execute(payload, makeContext());
      expect(response.provider).toBe('OLLAMA');
      expect(response.creditFallback).toBeUndefined();
      expect(factsFor).not.toHaveBeenCalled();
    });

    it.each(['ASK', 'FALLBACK', 'STOP'] as const)(
      '%s: a wallet with no ceiling from auth means no guard, the paid model answers',
      async (mode) => {
        const access = createFakePaygAccessControl();
        withFacts(access, mode, NO_CEILING);
        queueProvider(cloudOk);
        const response = await build(access).execute(autoPayload(WITH_FREE), makeContext());
        expect(response.provider).toBe('OPENAI');
        expect(response.creditFallback).toBeUndefined();
      },
    );

    it('an unreadable setting or wallet means no guard: today behaviour', async () => {
      const access = createFakePaygAccessControl();
      withFacts(access, 'STOP', 'THROWS');
      queueProvider(cloudOk);
      const response = await build(access).execute(autoPayload(WITH_FREE), makeContext());
      expect(response.provider).toBe('OPENAI');
      expect(response.creditFallback).toBeUndefined();
    });

    it("a picked (manual) model is the user's own choice: the guard is not consulted", async () => {
      const access = createFakePaygAccessControl();
      const factsFor = withFacts(access, 'STOP', SPENDS_CREDIT);
      queueProvider(cloudOk);
      const payload = {
        ...autoPayload(WITH_FREE),
        routingMode: 'MANUAL_MODEL',
        pickedModelSubstitutes: [],
      } as unknown as MessageRoutedData;
      const response = await build(access).execute(payload, makeContext());
      expect(response.provider).toBe('OPENAI');
      expect(factsFor).not.toHaveBeenCalled();
    });
  });

  describe('credit is spent last, and never silently', () => {
    it.each(['ASK', 'FALLBACK'] as const)(
      '%s: no included model on offer, so the paid model answers and the notice says credit was used',
      async (mode) => {
        const access = createFakePaygAccessControl();
        withFacts(access, mode, SPENDS_CREDIT);
        queueProvider(cloudOk);
        const response = await build(access).execute(autoPayload(PAID_ONLY), makeContext());
        expect(response.provider).toBe('OPENAI');
        expect(response.creditFallback).toEqual({
          originalProvider: 'OPENAI',
          originalModel: 'gpt-4.1',
          reason: 'CREDIT_USED_NO_INCLUDED_MODEL',
          mode,
        });
      },
    );

    it('STOP: no included model on offer still refuses instead of spending credit', async () => {
      const access = createFakePaygAccessControl();
      withFacts(access, 'STOP', SPENDS_CREDIT);
      queueProvider(cloudOk);
      const error = await build(access)
        .execute(autoPayload(PAID_ONLY), makeContext())
        .catch((caught: unknown) => caught);
      expect((error as BusinessException).getStatus()).toBe(HttpStatus.PAYMENT_REQUIRED);
      expect(access.reserveCredit).not.toHaveBeenCalled();
    });

    it('the included model fails: the set-aside paid model then answers last, with the notice', async () => {
      const access = createFakePaygAccessControl();
      withFacts(access, 'ASK', SPENDS_CREDIT);
      queueProvider(PROVIDER_DOWN, cloudOk);
      const response = await build(access).execute(autoPayload(WITH_FREE), makeContext());
      expect(response.provider).toBe('OPENAI');
      expect(response.creditFallback?.reason).toBe('CREDIT_USED_NO_INCLUDED_MODEL');
      expect(reserved(access)).toEqual(['OLLAMA', 'OPENAI']);
    });
  });
});
