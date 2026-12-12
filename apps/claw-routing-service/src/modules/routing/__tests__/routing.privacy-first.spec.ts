import { type Mock, vi } from 'vitest';
import { RoutingRefusalCode } from '@claw/shared-types';

import { RoutingMode } from '../../../generated/prisma';
import { CapabilityRouterManager } from '../managers/capability-router.manager';
import { ComplexityClassifierManager } from '../managers/complexity-classifier.manager';
import { ImageDetectionManager } from '../managers/image-detection.manager';
import { PlanUnsatisfiedDecisionManager } from '../managers/plan-unsatisfied-decision.manager';
import { RouterEducationManager } from '../managers/router-education.manager';
import { RouterShadowEvaluationManager } from '../managers/router-shadow-evaluation.manager';
import { RoutingManager } from '../managers/routing.manager';
import { SemanticIntentAnalyzerManager } from '../../intelligence/managers/semantic-intent-analyzer.manager';
import { AIRoutePlannerManager } from '../../intelligence/managers/ai-route-planner.manager';
import { createDefaultSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { httpRequest } from '../../../common/utilities';
import { type RoutingContext, type RoutingDecisionResult } from '../types/routing.types';

vi.mock('../../../common/utilities', async () => ({
  ...(await vi.importActual('../../../common/utilities')),
  httpRequest: vi.fn(),
}));

process.env['ROUTING_DATABASE_URL'] = 'postgresql://user:pass@localhost:5444/claw_routing';
process.env['REDIS_URL'] = 'redis://localhost:6379';
process.env['RABBITMQ_URL'] = 'amqp://localhost:5672';
process.env['JWT_SECRET'] = 'test-jwt-secret-value-at-least-32-characters-long';

/**
 * Owner decision 2026-11-30: privacy-first never sends a prompt to a cloud model. With no local
 * model the turn is refused with PRIVACY_FIRST_NO_LOCAL_MODEL. Before it, routing answered with
 * ANTHROPIC and a cloud fallback chain.
 */

const installed = (name: string, tag = '4b') => ({
  name,
  tag,
  category: null,
  roles: [],
  capabilities: [],
  parameterCount: null,
});

const router = { route: vi.fn() };
const cloudRouter = { route: vi.fn() };
const eligibility = {
  resolveEligibleDeployments: vi
    .fn()
    .mockResolvedValue([{ id: 'c1', provider: 'ANTHROPIC', providerModelId: 'claude-sonnet-4' }]),
  rankDecisionByModalityFit: vi.fn((decision: unknown) => Promise.resolve(decision)),
};
const turnIntent = { classify: vi.fn().mockResolvedValue(null) };
const policies = { findActivePolicies: vi.fn().mockResolvedValue([]) };

function build(models: ReturnType<typeof installed>[]): {
  manager: RoutingManager;
  promptBuilder: { getInstalledModels: Mock; fetchInstalledModels: Mock };
} {
  const promptBuilder = {
    // A stale cache that still lists a local model must never decide this.
    getInstalledModels: vi.fn().mockResolvedValue([installed('stale-cached')]),
    fetchInstalledModels: vi.fn().mockResolvedValue(models),
    invalidateCache: vi.fn(),
  };
  return {
    promptBuilder,
    manager: new RoutingManager(
      policies as never,
      router as never,
      promptBuilder as never,
      new ComplexityClassifierManager(),
      new CapabilityRouterManager(),
      new ImageDetectionManager(),
      cloudRouter as never,
      eligibility as never,
      { buildPrompt: vi.fn() } as never,
      { resolve: vi.fn().mockResolvedValue(null) } as never,
      turnIntent as never,
    ),
  };
}

const context = (overrides: Partial<RoutingContext> = {}): RoutingContext => ({
  message: 'Summarise my medical results',
  threadId: 't1',
  userId: 'u1',
  userMode: RoutingMode.PRIVACY_FIRST,
  connectorHealth: { ANTHROPIC: true, OPENAI: true, GEMINI: true, OLLAMA: true },
  runtimeHealth: { OLLAMA: true },
  ...overrides,
});

function expectRefusal(decision: RoutingDecisionResult): void {
  expect(decision).toMatchObject({
    selectedProvider: 'UNAVAILABLE',
    selectedModel: 'NONE',
    routingMode: RoutingMode.PRIVACY_FIRST,
    privacyClass: 'local',
    fallbackChain: [],
    routingRefusalCode: RoutingRefusalCode.PRIVACY_FIRST_NO_LOCAL_MODEL,
  });
  expect(decision.reasonTags).toContain('privacy_first_no_local_model');
}

function expectNoModelWasAsked(): void {
  expect(router.route).not.toHaveBeenCalled();
  expect(cloudRouter.route).not.toHaveBeenCalled();
  expect(turnIntent.classify).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  policies.findActivePolicies.mockResolvedValue([]);
});

describe('privacy-first with no local model', () => {
  it('refuses when the local runtime is down', async () => {
    const { manager } = build([installed('gemma3')]);
    expectRefusal(await manager.evaluateRoute(context({ runtimeHealth: { OLLAMA: false } })));
    expectNoModelWasAsked();
  });

  it('refuses when the local latency circuit is open', async () => {
    const { manager } = build([installed('gemma3')]);
    expectRefusal(
      await manager.evaluateRoute(
        context({ providerCircuitOpenUntil: { 'local-ollama': Date.now() + 60_000 } }),
      ),
    );
  });

  it('refuses when nothing is installed', async () => {
    const { manager } = build([]);
    expectRefusal(await manager.evaluateRoute(context()));
  });

  it('refuses when the only installed models forward to a hosted cloud', async () => {
    const { manager } = build([
      installed('deepseek-v4-pro', 'cloud'),
      installed('x', '120b-cloud'),
    ]);
    expectRefusal(await manager.evaluateRoute(context()));
  });

  it('refuses a file request too: writing the file needs a model', async () => {
    const { manager } = build([]);
    expectRefusal(
      await manager.evaluateRoute(
        context({ message: 'export a CSV of the top 5 programming languages' }),
      ),
    );
    expectNoModelWasAsked();
  });

  it('refuses when an administrator policy turns AUTO into privacy-first', async () => {
    policies.findActivePolicies.mockResolvedValue([
      { id: 'p1', name: 'Privacy', priority: 0, routingMode: RoutingMode.PRIVACY_FIRST },
    ]);
    const { manager } = build([]);
    expectRefusal(await manager.evaluateRoute(context({ userMode: RoutingMode.AUTO })));
    expectNoModelWasAsked();
  });

  it('keeps an image request on the local image runtime', async () => {
    const { manager } = build([]);
    const decision = await manager.evaluateRoute(
      context({ message: 'draw a picture of a mountain at sunrise' }),
    );
    expect(decision.selectedProvider).toBe('IMAGE_LOCAL');
    expect(decision.fallbackChain.every((entry) => entry.provider === 'IMAGE_LOCAL')).toBe(true);
  });
});

describe('privacy-first with a local model', () => {
  it('answers locally with a chain that never leaves the machine', async () => {
    const { manager } = build([installed('gemma3')]);
    const decision = await manager.evaluateRoute(context());
    expect(decision).toMatchObject({ selectedProvider: 'local-ollama', selectedModel: 'AUTO' });
    expect(decision.routingRefusalCode).toBeUndefined();
    expect(decision.fallbackChain.every((entry) => entry.provider === 'local-ollama')).toBe(true);
  });

  it('names an on-premise model when a cloud-forwarding one is installed beside it', async () => {
    const { manager } = build([installed('kimi-k2.6', 'cloud'), installed('gemma3', '4b')]);
    expect((await manager.evaluateRoute(context())).selectedModel).toBe('gemma3:4b');
  });

  it('names a general chat model before a router-only or specialist one', async () => {
    const { manager } = build([
      installed('kimi-k2.6', 'cloud'),
      { ...installed('qwen3', '1.7b'), category: 'ROUTING' as never },
      { ...installed('medgemma', 'latest'), category: 'MEDICAL' as never },
      { ...installed('llama3.2', 'latest'), category: 'GENERAL' as never },
    ]);
    expect((await manager.evaluateRoute(context())).selectedModel).toBe('llama3.2:latest');
  });

  // routing hears `OLLAMA` is healthy only when a model is pulled, so after a restart the
  // health is unknown: the runtime's own list, read now, is the evidence.
  it('uses a local model the runtime lists when no health was ever reported', async () => {
    const { manager, promptBuilder } = build([installed('gemma3')]);
    const decision = await manager.evaluateRoute(context({ runtimeHealth: {} }));
    expect(decision.selectedProvider).toBe('local-ollama');
    expect(promptBuilder.fetchInstalledModels).toHaveBeenCalledTimes(1);
    expect(promptBuilder.getInstalledModels).not.toHaveBeenCalled();
  });
});

describe('what runs after the privacy-first handler', () => {
  const bestCloudProfile = {
    provider: 'ANTHROPIC',
    model: 'claude-sonnet-4',
    topicKey: 'general',
    weightedSuccessScore: 0.99,
    confidenceInProfile: 0.9,
    sampleSize: 500,
    calibrationTrustScore: 0.9,
  };
  const education = (): RouterEducationManager =>
    new RouterEducationManager(
      {
        findModelProfile: vi.fn().mockResolvedValue(null),
        findBestModelProfile: vi.fn().mockResolvedValue(bestCloudProfile),
        findWorkspacePrior: vi.fn().mockResolvedValue(null),
      } as never,
      { resolveNudge: vi.fn().mockResolvedValue(null) } as never,
    );

  it.each([
    [RoutingMode.PRIVACY_FIRST, 0.85, 'local'],
    [RoutingMode.LOCAL_ONLY, 0.8, 'local'],
    [RoutingMode.AUTO, 0.5, 'local'],
  ])(
    'learned calibration never moves a local %s pick to a cloud model',
    async (mode, confidence, privacyClass) => {
      const result = await education().calibrateDecision(
        {
          selectedProvider: 'local-ollama',
          selectedModel: 'AUTO',
          routingMode: mode,
          confidence,
          reasonTags: [],
          privacyClass,
          costClass: 'free',
          fallbackChain: [],
        },
        context({ userMode: mode }),
      );
      expect(result.decision.selectedProvider).toBe('local-ollama');
      expect(result.decision.reasonTags).not.toContain('learned_profile_override');
    },
  );

  it('the plan gate keeps the privacy refusal instead of offering a cloud substitute', async () => {
    const planManager = new PlanUnsatisfiedDecisionManager(eligibility as never);
    const resolved = await planManager.resolve(
      {
        selectedProvider: 'local-ollama',
        selectedModel: 'AUTO',
        routingMode: RoutingMode.PRIVACY_FIRST,
        confidence: 0.85,
        reasonTags: ['privacy_first'],
        privacyClass: 'unknown',
        costClass: 'free',
        fallbackChain: [],
      },
      context(),
    );
    expect(resolved.selectedProvider).toBe('UNAVAILABLE');
    expect(eligibility.resolveEligibleDeployments).not.toHaveBeenCalled();
  });

  it('the cloud-router replay refuses a stored privacy-first message', async () => {
    const decisions = {
      findByIdWithOutcome: vi.fn().mockResolvedValue({
        id: 'd1',
        threadId: 't1',
        routingMode: RoutingMode.PRIVACY_FIRST,
        messageContent: 'my diagnosis',
        selectedProvider: 'local-ollama',
        selectedModel: 'AUTO',
        reasonTags: [],
        outcomes: [],
      }),
    };
    const shadow = new RouterShadowEvaluationManager(
      decisions as never,
      cloudRouter as never,
      eligibility as never,
      { buildPrompt: vi.fn() } as never,
    );
    await expect(shadow.compareLegacyVsCloud('d1')).rejects.toMatchObject({
      code: RoutingRefusalCode.PRIVACY_FIRST_NO_LOCAL_MODEL,
    });
    expect(cloudRouter.route).not.toHaveBeenCalled();
    expect(eligibility.resolveEligibleDeployments).not.toHaveBeenCalled();
  });

  it.each([RoutingMode.PRIVACY_FIRST, RoutingMode.LOCAL_ONLY])(
    'the semantic analyzer and the route planner send no %s prompt anywhere',
    async (mode) => {
      const analysis = await new SemanticIntentAnalyzerManager(
        createDefaultSettingsReader(),
      ).analyzeWithForceEnabled({
        threadId: 't1',
        message: 'my diagnosis',
        routingMode: mode,
        keywordSignals: [],
      });
      const plan = await new AIRoutePlannerManager(createDefaultSettingsReader()).plan({
        threadId: 't1',
        message: 'my diagnosis',
        routingMode: mode,
        semanticIntent: { privacyClass: 'local' } as never,
        candidates: [],
        routerModel: 'deepseek-v4-pro:cloud',
      });
      expect(analysis.status).toBe('SKIPPED_ROUTER_UNAVAILABLE');
      expect(plan.status).toBe('SKIPPED_NO_ANALYSIS');
      expect(httpRequest).not.toHaveBeenCalled();
    },
  );
});
