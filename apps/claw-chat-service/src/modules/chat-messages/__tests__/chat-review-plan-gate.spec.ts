import { type Mock, vi } from 'vitest';
import type { PaygMeter } from '@claw/shared-entitlements';
import { ModelCostClass, Permission, PlanModelAccessMode, UserRole } from '@claw/shared-types';

import { JudgeDecision } from '../../../common/enums';
import {
  CRITIC_CLOUD_MODELS,
  CRITIC_NO_ALLOWED_MODEL_SUMMARY,
} from '../constants/judge-referee.constants';
import { JudgeRefereeManager } from '../managers/judge-referee.manager';
import { AccessControlService } from '../services/access-control.service';
import type { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse, MessageRoutedData, ThreadSettings } from '../types/execution.types';
import type { JudgeRefereeConfig } from '../types/judge-referee.types';
import { costClassKey } from '../utilities/model-cost-class-key.utility';

// 2026-11-29 billing gap: normal chat's judge and critic had no per-model plan
// check. A model the USER picked now passes the same plan access and
// own-published-price check as any other model. The local default judge is never
// refused; since 2026-11-30 the automatic critic only runs a model the plan allows.

const getEntitlements = vi.fn();
const exposure = vi.hoisted(() => ({
  isExposed: vi.fn(),
  hasPublishedPrice: vi.fn(),
  getCostClass: vi.fn(),
  getModelsAboveFreeCap: vi.fn(),
}));

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return exposure;
  }),
}));
vi.mock('@claw/shared-entitlements', async () => {
  const actual = await vi.importActual('@claw/shared-entitlements');
  return {
    ...actual,
    EntitlementsAdapter: vi.fn(function () {
      return {
        getEntitlements: (...args: unknown[]) => getEntitlements(...args),
        finalizeQuota: vi.fn(),
      };
    }),
  };
});
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn().mockReturnValue({ AUTH_SERVICE_URL: 'http://auth:4001' }) },
}));

const allowed = (provider: string, model: string, allowAsJudge = true): unknown => ({
  provider,
  model,
  isAllowed: true,
  allowAsPrimary: true,
  allowAsFallback: true,
  allowAsJudge,
  allowInCompare: true,
});

function entitlements(overrides: Record<string, unknown> = {}): unknown {
  return {
    userId: 'u1',
    role: UserRole.USER,
    isAdmin: false,
    permissions: [Permission.CHAT_USE, Permission.JUDGE_USE],
    plan: {
      id: 'plan-1',
      slug: 'starter',
      name: 'Starter',
      featureGates: { allowJudgeMode: true, allowCriticReview: true },
    },
    modelAccessMode: PlanModelAccessMode.ALLOW_LIST,
    allowedModels: [allowed('GEMINI', 'gemini-2.5-flash')],
    allowedProviders: [],
    quota: { dailyLimit: 100_000, used: 0, remaining: 100_000, unlimited: false },
    ...overrides,
  };
}

const ACCEPT = JSON.stringify({
  decision: 'ACCEPT',
  summary: 'OK',
  reasoning: 'Looks good',
  confidence: 0.9,
  responseType: 'verification_note',
  response: 'OK',
  recommendedChanges: [],
});
const CRITIC_OK = JSON.stringify({ feedback: [], score: 0.95, summary: 'fine' });

const answer: LlmResponse = {
  content: 'the answer',
  provider: 'OPENAI',
  model: 'gpt-4o-mini',
  latencyMs: 10,
  usedFallback: false,
};
const context = {
  userId: 'u1',
  systemPrompt: null,
  threadMessages: [{ role: 'USER', content: 'What is 2+2?' }],
  fileContents: [],
} as unknown as AssembledContext;
const payload = {
  messageId: 'm1',
  threadId: 't1',
  selectedProvider: 'OPENAI',
  selectedModel: 'gpt-4o-mini',
  routingMode: 'MANUAL_MODEL',
  timestamp: new Date().toISOString(),
  judgeEnabled: true,
} as MessageRoutedData;

describe('normal chat judge and critic: per-model plan and price check', () => {
  let callProvider: Mock;
  let manager: JudgeRefereeManager;

  // Exactly the config runJudgeRefereePipeline builds: no userId on it.
  const config = (overrides: Partial<JudgeRefereeConfig> = {}): JudgeRefereeConfig => ({
    enabled: true,
    category: undefined,
    routingMode: 'MANUAL_MODEL',
    isLocalOnly: false,
    criticEnabled: false,
    criticModel: null,
    ...overrides,
  });
  const evaluate = (
    settings: ThreadSettings | undefined,
    overrides: Partial<JudgeRefereeConfig> = {},
  ) => manager.evaluate(answer, context, config(overrides), payload, settings);
  const dialled = (): string[] =>
    callProvider.mock.calls.map((call) => `${String(call[0])}/${String(call[1])}`);

  beforeEach(() => {
    vi.clearAllMocks();
    getEntitlements.mockResolvedValue(entitlements());
    exposure.isExposed.mockResolvedValue(true);
    exposure.hasPublishedPrice.mockResolvedValue(true);
    exposure.getCostClass.mockResolvedValue(ModelCostClass.CHEAP);
    exposure.getModelsAboveFreeCap.mockResolvedValue(new Set());
    callProvider = vi.fn(async (provider: string, model: string, reviewContext: unknown) => {
      const system = String((reviewContext as AssembledContext).systemPrompt);
      return {
        content: system.includes('"decision"') ? ACCEPT : CRITIC_OK,
        provider,
        model,
        latencyMs: 1,
        usedFallback: false,
      };
    });
    const access = new AccessControlService({} as unknown as PaygMeter);
    manager = new JudgeRefereeManager(
      {
        emitJudgeEvaluating: vi.fn(),
        emitOrchestrationStage: vi.fn(),
      } as unknown as ChatStreamService,
      {
        resolveDefaultModel: vi.fn().mockResolvedValue('gemma3:4b'),
      } as unknown as LocalModelSelectionService,
      access,
    );
    manager.setExecutionManager({ callProvider } as unknown as ChatExecutionManager);
  });

  it('refuses a picked judge outside the plan: no call, verdict unavailable', async () => {
    const result = await evaluate({ judgeModel: 'ANTHROPIC:claude-opus-4' });

    expect(dialled()).toEqual([]);
    expect(result.judgeVerdict.decision).toBe(JudgeDecision.UNAVAILABLE);
    expect(result.judgeVerdict.wasFallback).toBe(true);
    expect(result.originalResponse.content).toBe('the answer');
  });

  it('refuses a picked judge that the plan allows in chat but not as a judge', async () => {
    getEntitlements.mockResolvedValue(
      entitlements({ allowedModels: [allowed('GEMINI', 'gemini-2.5-flash', false)] }),
    );

    await evaluate({ judgeModel: 'GEMINI:gemini-2.5-flash' });

    expect(dialled()).toEqual([]);
  });

  // 2026-11-30: 12 working production models only had a stand-in rate. A chat judge keeps billing them as
  // before; the credit hold still refuses a model it cannot price at all.
  it('keeps a picked judge that only has a stand-in rate', async () => {
    exposure.hasPublishedPrice.mockResolvedValue(false);

    await evaluate({ judgeModel: 'GEMINI:gemini-2.5-flash' });

    expect(dialled().length).toBeGreaterThan(0);
  });

  it('refuses a picked judge outside the plan cost classes', async () => {
    getEntitlements.mockResolvedValue(
      entitlements({
        modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
        allowedCostClasses: [ModelCostClass.CHEAP],
        allowedModels: [],
      }),
    );
    exposure.getCostClass.mockResolvedValue(ModelCostClass.PREMIUM);

    await evaluate({ judgeModel: 'OPENAI:gpt-5' });

    expect(dialled()).toEqual([]);
  });

  it('calls a picked judge the plan allows', async () => {
    const result = await evaluate({ judgeModel: 'GEMINI:gemini-2.5-flash' });

    expect(dialled()).toEqual(['GEMINI/gemini-2.5-flash']);
    expect(result.judgeVerdict.decision).toBe(JudgeDecision.ACCEPT);
  });

  it('refuses a picked critic outside the plan and still runs the allowed judge', async () => {
    const result = await evaluate(
      { judgeModel: 'GEMINI:gemini-2.5-flash' },
      { criticEnabled: true, criticModel: 'ANTHROPIC:claude-opus-4' },
    );

    expect(dialled()).toEqual(['GEMINI/gemini-2.5-flash']);
    expect(result.criticEvaluation.parseFailed).toBe(true);
    expect(result.criticEvaluation.requested).toBe(true);
    expect(result.judgeVerdict.decision).toBe(JudgeDecision.ACCEPT);
  });

  it.each([undefined, { judgeModel: null }, { judgeModel: 'AUTO' }, { judgeModel: 'gemma3:4b' }])(
    'the platform default or a local judge (%o) works on a plan that allows no model',
    async (settings) => {
      getEntitlements.mockResolvedValue(
        entitlements({ modelAccessMode: PlanModelAccessMode.DENY_ALL, allowedModels: [] }),
      );

      const result = await evaluate(settings);

      expect(dialled()).toEqual(['local-ollama/gemma3:4b']);
      expect(result.judgeVerdict.decision).toBe(JudgeDecision.ACCEPT);
    },
  );

  // Owner decision 2026-11-30: the automatic critic spends the user's credit, so it may only use a model
  // the user's plan allows, checked like a pick (judge access with the cost class, exposure, own price).
  describe('the automatic critic', () => {
    const critic = { criticEnabled: true, criticModel: null };
    const costClassPlan = (classes: ModelCostClass[]): unknown =>
      entitlements({
        modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
        allowedCostClasses: classes,
        allowedModels: [],
      });
    const automatic = CRITIC_CLOUD_MODELS.filter((entry) => entry.provider !== answer.provider);
    const label = (entry: { provider: string; model: string } | undefined): string =>
      `${String(entry?.provider)}/${String(entry?.model)}`;

    it('uses the cloud critic the plan allows, never one it refuses', async () => {
      // The retired Anthropic critic left the list, so for an OpenAI answer the one automatic critic is Gemini.
      expect(automatic.map(label)).toEqual(['GEMINI/gemini-2.5-flash']);
      getEntitlements.mockResolvedValue(
        entitlements({
          allowedModels: [allowed(automatic[0]?.provider ?? '', automatic[0]?.model ?? '')],
        }),
      );

      await evaluate(undefined, critic);

      expect(dialled()).toEqual([label(automatic[0]), 'local-ollama/gemma3:4b']);
    });

    it('falls back to the installed local model when the plan allows no cloud critic', async () => {
      getEntitlements.mockResolvedValue(costClassPlan([ModelCostClass.FREE]));
      exposure.getCostClass.mockImplementation(async (provider: string) =>
        provider === 'OLLAMA' ? ModelCostClass.FREE : ModelCostClass.PREMIUM,
      );

      await evaluate(undefined, critic);

      expect(dialled()).toEqual(['local-ollama/gemma3:4b', 'local-ollama/gemma3:4b']);
    });

    it('skips with an honest note when no critic model is on the plan', async () => {
      getEntitlements.mockResolvedValue(
        entitlements({ modelAccessMode: PlanModelAccessMode.DENY_ALL, allowedModels: [] }),
      );

      const result = await evaluate(undefined, critic);

      expect(dialled()).toEqual(['local-ollama/gemma3:4b']);
      expect(result.criticEvaluation).toMatchObject({
        requested: true,
        parseFailed: true,
        model: '',
        summary: CRITIC_NO_ALLOWED_MODEL_SUMMARY,
      });
      expect(result.judgeVerdict.decision).toBe(JudgeDecision.ACCEPT);
    });

    it('never uses a cloud critic that only has a stand-in rate', async () => {
      exposure.hasPublishedPrice.mockResolvedValue(false);
      getEntitlements.mockResolvedValue(
        entitlements({ modelAccessMode: PlanModelAccessMode.ALLOW_ALL, allowedModels: [] }),
      );

      await evaluate(undefined, critic);

      expect(dialled()).toEqual(['local-ollama/gemma3:4b', 'local-ollama/gemma3:4b']);
    });

    it('never uses a model above the free plan price limit, which would spend credit', async () => {
      getEntitlements.mockResolvedValue(
        entitlements({
          modelAccessMode: PlanModelAccessMode.ALLOW_ALL,
          allowedModels: [],
          freeCreditMaxModelOutputMicroUsd: 1_000_000,
        }),
      );
      exposure.getModelsAboveFreeCap.mockImplementation(
        async (pairs: Array<{ provider: string; model: string }>) =>
          new Set(pairs.map((pair) => costClassKey(pair.provider, pair.model))),
      );

      await evaluate(undefined, critic);

      expect(dialled()).toEqual(['local-ollama/gemma3:4b', 'local-ollama/gemma3:4b']);
    });

    it('skips when entitlements cannot be read', async () => {
      getEntitlements.mockRejectedValue(new Error('auth down'));

      const result = await evaluate(undefined, critic);

      expect(result.criticEvaluation.summary).toBe(CRITIC_NO_ALLOWED_MODEL_SUMMARY);
      expect(dialled()).toEqual(['local-ollama/gemma3:4b']);
    });
  });

  it('an administrator may pick any judge', async () => {
    getEntitlements.mockResolvedValue(
      entitlements({ isAdmin: true, role: UserRole.ADMIN, allowedModels: [] }),
    );

    await evaluate({ judgeModel: 'ANTHROPIC:claude-opus-4' });

    expect(dialled()).toEqual(['ANTHROPIC/claude-opus-4']);
  });

  it('fails closed when entitlements cannot be read', async () => {
    getEntitlements.mockRejectedValue(new Error('auth down'));

    await evaluate({ judgeModel: 'GEMINI:gemini-2.5-flash' });

    expect(dialled()).toEqual([]);
  });
});
