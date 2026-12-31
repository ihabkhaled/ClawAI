import { type Mock, vi } from 'vitest';
import { EventPattern } from '@claw/shared-types';

import { RoutingMode } from '../../../generated/prisma';
import { httpRequest } from '../../../common/utilities';
import { CapabilityRouterManager } from '../managers/capability-router.manager';
import { ComplexityClassifierManager } from '../managers/complexity-classifier.manager';
import { ImageDetectionManager } from '../managers/image-detection.manager';
import { PlanUnsatisfiedDecisionManager } from '../managers/plan-unsatisfied-decision.manager';
import { RoutingManager } from '../managers/routing.manager';
import { RoutingService } from '../services/routing.service';

vi.mock('../../../common/utilities', async () => ({
  ...(await vi.importActual('../../../common/utilities')),
  httpRequest: vi.fn(),
}));

// AppConfig validates the whole environment on first access.
process.env['ROUTING_DATABASE_URL'] = 'postgresql://user:pass@localhost:5444/claw_routing';
process.env['REDIS_URL'] = 'redis://localhost:6379';
process.env['RABBITMQ_URL'] = 'amqp://localhost:5672';
process.env['JWT_SECRET'] = 'test-jwt-secret-value-at-least-32-characters-long';

/**
 * The plan gate through the real consumer: a `message.created` goes in, the real
 * RoutingManager decides, and the assertion is on the `message.routed` that
 * chat-service executes. chat-service dials `selectedProvider/selectedModel` and
 * then `fallbackChain` without asking the plan again, so every one of them must
 * be allowed.
 */

// The cost classes of every model routing can name by itself in these turns.
const CLASSES: Record<string, string> = {
  'ANTHROPIC/claude-sonnet-4-6': 'PREMIUM',
  'ANTHROPIC/claude-opus-4': 'ULTRA',
  'OPENAI/gpt-4o-mini': 'PREMIUM',
  'GEMINI/gemini-2.5-flash': 'PREMIUM',
  'GROK/grok-3-mini': 'PREMIUM',
  'OLLAMA/glm-5.2': 'PREMIUM',
  'OLLAMA/kimi-k2.6': 'PREMIUM',
  // routing-service prices a local runtime under OLLAMA, never under `local-ollama`.
  'OLLAMA/AUTO': 'FREE',
  // A picture model is priced under its connector, never under `IMAGE_GEMINI`.
  'GEMINI/gemini-nano-banana-2.1': 'STANDARD',
  'OPENAI/gpt-image-2.6-flare': 'STANDARD',
};

/** What chat-service publishes for a Free user: no model list, three cost classes. */
const FREE_PLAN = {
  modelAccessMode: 'ALLOW_COST_CLASSES',
  allowedModels: ['__CLAW_PLAN_DENY_ALL__'],
  allowedCostClasses: ['FREE', 'CHEAP', 'STANDARD'],
};

type Routed = {
  selectedProvider: string;
  selectedModel: string;
  fallbackChain: Array<{ provider: string; model: string }>;
  routingRefusalCode?: string;
};

type Harness = {
  route: (payload: Record<string, unknown>) => Promise<Routed>;
  eligibility: { resolveEligibleDeployments: Mock; rankDecisionByModalityFit: Mock };
  storedDecisions: Mock;
};

async function harness(
  eligible: Array<{ id: string; provider: string; providerModelId: string }> = [],
): Promise<Harness> {
  vi.mocked(httpRequest).mockResolvedValue({
    ok: true,
    status: 200,
    data: { connectors: [] },
  });
  const eligibility = {
    resolveEligibleDeployments: vi.fn().mockResolvedValue(eligible),
    rankDecisionByModalityFit: vi.fn((decision: unknown) => Promise.resolve(decision)),
  };
  const routingManager = new RoutingManager(
    { findActivePolicies: vi.fn().mockResolvedValue([]) } as never,
    { route: vi.fn().mockResolvedValue(null) } as never,
    {
      fetchInstalledModels: vi.fn().mockResolvedValue([]),
      getInstalledModels: vi.fn().mockResolvedValue([]),
      invalidateCache: vi.fn(),
    } as never,
    new ComplexityClassifierManager(),
    new CapabilityRouterManager(),
    new ImageDetectionManager(),
    // The cloud router is down, so AUTO falls back to the hard-coded heuristics.
    { route: vi.fn().mockResolvedValue({ available: false, reason: 'disabled' }) } as never,
    eligibility as never,
    { buildPrompt: vi.fn().mockReturnValue('prompt') } as never,
    { resolve: vi.fn().mockResolvedValue(null) } as never,
  );
  const published: Array<[string, unknown]> = [];
  const rabbit = {
    publish: vi.fn((pattern: string, data: unknown) => {
      published.push([pattern, data]);
      return Promise.resolve();
    }),
    subscribe: vi.fn().mockResolvedValue(undefined),
  };
  const storedDecisions = vi.fn().mockResolvedValue({ id: 'decision-1' });
  const service = new RoutingService(
    {} as never,
    { create: storedDecisions } as never,
    routingManager,
    {} as never,
    {} as never,
    {} as never,
    {
      calibrateDecision: vi.fn((decision: unknown) =>
        Promise.resolve({ decision, changed: false }),
      ),
    } as never,
    rabbit as never,
    { invalidateCache: vi.fn(), getInstalledModels: vi.fn().mockResolvedValue([]) } as never,
    { isFrontierAvailable: () => false } as never,
    { analyze: vi.fn() } as never,
    { plan: vi.fn() } as never,
    {
      selectWorkflow: vi
        .fn()
        .mockReturnValue({ kind: 'DIRECT_LLM', reason: 'default', alternatives: [] }),
    } as never,
    { findExecutionCandidates: vi.fn().mockResolvedValue([]) } as never,
    undefined,
    undefined,
    {
      getKnownCostClass: vi.fn((provider: string, model: string) =>
        Promise.resolve(CLASSES[`${provider}/${model}`]),
      ),
    } as never,
    new PlanUnsatisfiedDecisionManager(eligibility as never),
  );
  await service.onModuleInit();
  const handler = rabbit.subscribe.mock.calls.find(
    ([pattern]) => pattern === EventPattern.MESSAGE_CREATED,
  )?.[1] as (data: unknown) => Promise<void>;
  return {
    eligibility,
    storedDecisions,
    route: async (payload) => {
      await handler({
        messageId: 'm1',
        threadId: 't1',
        userId: 'u1',
        content: 'explain vector search',
        routingMode: RoutingMode.AUTO,
        ...payload,
      });
      return published.find(([pattern]) => pattern === EventPattern.MESSAGE_ROUTED)?.[1] as Routed;
    },
  };
}

function dialled(routed: Routed): string[] {
  return [
    `${routed.selectedProvider}/${routed.selectedModel}`,
    ...routed.fallbackChain.map((entry) => `${entry.provider}/${entry.model}`),
  ];
}

describe('routing plan gate, message.created to message.routed', () => {
  // Owner decision 2026-11-30. The plan gate runs after routing: it must neither relabel the
  // privacy refusal as a plan one nor offer the eligible cloud model it has to hand.
  it('publishes the privacy-first refusal with its own code and no cloud substitute', async () => {
    const { route, eligibility } = await harness([
      { id: 'a', provider: 'GEMINI', providerModelId: 'allowed-a' },
    ]);

    const routed = await route({ ...FREE_PLAN, routingMode: RoutingMode.PRIVACY_FIRST });

    expect(dialled(routed)).toEqual(['UNAVAILABLE/NONE']);
    expect(routed.routingRefusalCode).toBe('PRIVACY_FIRST_NO_LOCAL_MODEL');
    expect(eligibility.resolveEligibleDeployments).not.toHaveBeenCalled();
  });

  it('never publishes a model outside the plan when AUTO has nothing it can allow', async () => {
    const { route } = await harness();

    const routed = await route(FREE_PLAN);

    expect(dialled(routed)).toEqual(['UNAVAILABLE/NONE']);
    expect(routed.routingRefusalCode).toBe('MODEL_NOT_ALLOWED_FOR_PLAN');
  });

  it('stores the refusal, not the rejected pick, as the decision', async () => {
    const { route, storedDecisions } = await harness();

    await route(FREE_PLAN);

    expect(storedDecisions).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedProvider: 'UNAVAILABLE',
        selectedModel: 'NONE',
        reasonTags: expect.arrayContaining(['plan_no_allowed_model']) as unknown,
        fallbackProvider: undefined,
        explanation: undefined,
      }),
    );
  });

  it('answers with an eligible model on the plan instead of the off-plan heuristic pick', async () => {
    const eligible = ['a', 'b', 'c', 'd', 'e'].map((name) => ({
      id: name,
      provider: 'GEMINI',
      providerModelId: `allowed-${name}`,
    }));
    const { route } = await harness(eligible);

    const routed = await route(FREE_PLAN);

    // The pick and at most three more, all from the plan-filtered eligible set.
    expect(dialled(routed)).toEqual([
      'GEMINI/allowed-a',
      'GEMINI/allowed-b',
      'GEMINI/allowed-c',
      'GEMINI/allowed-d',
    ]);
    expect(routed.routingRefusalCode).toBeUndefined();
  });

  it('gates the other modes where routing chooses the model', async () => {
    const { route } = await harness();

    const routed = await route({ ...FREE_PLAN, routingMode: RoutingMode.HIGH_REASONING });

    expect(dialled(routed)).toEqual(['UNAVAILABLE/NONE']);
  });

  it.each([
    ['a deny-all plan', { modelAccessMode: 'DENY_ALL', allowedModels: ['__CLAW_PLAN_DENY_ALL__'] }],
    ['a list naming no candidate', { modelAccessMode: 'ALLOW_LIST', allowedModels: ['X/y'] }],
    ['a mode this build does not know', { modelAccessMode: 'SOMETHING_NEW', allowedModels: [] }],
    ['a list with no mode', { allowedModels: ['X/y'] }],
  ])('refuses %s', async (_label, plan) => {
    const { route } = await harness();

    expect(dialled(await route(plan))).toEqual(['UNAVAILABLE/NONE']);
  });

  it('matches a list entry written with the provider decoration', async () => {
    const { route } = await harness();

    const routed = await route({
      modelAccessMode: 'ALLOW_LIST',
      allowedModels: ['GEMINI/models/gemini-2.5-flash'],
    });

    expect(dialled(routed)).toEqual(['GEMINI/gemini-2.5-flash']);
  });

  it.each(['ALLOW_ALL', 'LEGACY_UNRESTRICTED'])(
    'leaves a %s plan unrestricted, for the pick and for the candidates',
    async (modelAccessMode) => {
      const { route, eligibility } = await harness();

      const routed = await route({ modelAccessMode, allowedModels: [] });

      expect(routed.selectedProvider).toBe('ANTHROPIC');
      expect(routed.fallbackChain.length).toBeGreaterThan(0);
      expect(eligibility.resolveEligibleDeployments).toHaveBeenCalledWith(
        expect.objectContaining({ modelAccessAllowAll: true }),
      );
    },
  );

  it('leaves an event that carries no plan as it was', async () => {
    const { route } = await harness();

    expect((await route({ allowedModels: [] })).selectedProvider).toBe('ANTHROPIC');
  });

  it('never swaps a model the user picked: chat-service checked it at send', async () => {
    const { route } = await harness();

    const routed = await route({
      ...FREE_PLAN,
      routingMode: RoutingMode.MANUAL_MODEL,
      forcedProvider: 'ANTHROPIC',
      forcedModel: 'claude-opus-4',
    });

    expect(routed.selectedProvider).toBe('ANTHROPIC');
    expect(routed.routingRefusalCode).toBeUndefined();
  });

  it.each([
    ['an image', 'generate an image of a lighthouse at sunset', /^IMAGE_/u],
    ['a file', 'create a PDF file with a packing list', /^FILE_GENERATION$/u],
  ])(
    'keeps %s request on its capability route for a Free plan',
    async (_label, content, route_) => {
      const { route } = await harness();

      const routed = await route({ ...FREE_PLAN, content });

      expect(routed.selectedProvider).toMatch(route_);
      expect(routed.routingRefusalCode).toBeUndefined();
    },
  );

  it('keeps a local pick on a plan whose classes include the local price', async () => {
    const { route } = await harness();

    const routed = await route({ ...FREE_PLAN, routingMode: RoutingMode.LOCAL_ONLY });

    expect(routed.selectedProvider).toBe('local-ollama');
    expect(routed.routingRefusalCode).toBeUndefined();
  });

  it('refuses a local pick the plan forbids, and never moves it to a cloud model', async () => {
    const { route } = await harness([{ id: 'a', provider: 'GEMINI', providerModelId: 'allowed' }]);

    const routed = await route({
      modelAccessMode: 'ALLOW_LIST',
      allowedModels: ['GEMINI/allowed'],
      routingMode: RoutingMode.LOCAL_ONLY,
    });

    expect(dialled(routed)).toEqual(['UNAVAILABLE/NONE']);
  });

  it('refuses when the eligible models cannot be read', async () => {
    const { route, eligibility } = await harness();
    eligibility.resolveEligibleDeployments
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('database down'));

    expect(dialled(await route(FREE_PLAN))).toEqual(['UNAVAILABLE/NONE']);
  });

  describe('a picture model routing chose', () => {
    const DRAW = 'generate an image of a lighthouse at sunset';
    const GEMINI_IMAGE = 'IMAGE_GEMINI/gemini-nano-banana-2.1';
    const OPENAI_IMAGE = 'IMAGE_OPENAI/gpt-image-2.6-flare';
    const ALL = { modelAccessMode: 'ALLOW_ALL', allowedModels: [] };
    const HIDE_GEMINI = ['GEMINI/gemini-nano-banana-2.1', GEMINI_IMAGE];
    const HIDE_OPENAI = ['OPENAI/gpt-image-2.6-flare', OPENAI_IMAGE];

    it('is the usual one on a plan that hides nothing', async () => {
      const { route } = await harness();

      expect(dialled(await route({ ...ALL, content: DRAW }))[0]).toBe(GEMINI_IMAGE);
    });

    it('is never a hidden one: an allowed picture model takes its place', async () => {
      const { route } = await harness();

      const models = dialled(await route({ ...ALL, deniedModels: HIDE_GEMINI, content: DRAW }));

      expect(models[0]).toMatch(/^IMAGE_/u);
      expect(models).not.toContain(GEMINI_IMAGE);
    });

    it('leaves a hidden one out of the fallbacks', async () => {
      const { route } = await harness();

      const models = dialled(await route({ ...ALL, deniedModels: HIDE_OPENAI, content: DRAW }));

      expect(models[0]).toBe(GEMINI_IMAGE);
      expect(models).not.toContain(OPENAI_IMAGE);
    });

    it.each([
      ['everything is hidden', { ...ALL, deniedModels: ['*'] }],
      ['the plan denies all', { modelAccessMode: 'DENY_ALL', allowedModels: ['X/none'] }],
      [
        'the list names no picture model',
        { modelAccessMode: 'ALLOW_LIST', allowedModels: ['X/y'] },
      ],
    ])('refuses when %s, and never answers with a chat model', async (_label, plan) => {
      const { route, eligibility } = await harness([
        { id: 'a', provider: 'GEMINI', providerModelId: 'chat-model' },
      ]);

      const routed = await route({ ...plan, content: DRAW });

      expect(dialled(routed)).toEqual(['UNAVAILABLE/NONE']);
      expect(routed.routingRefusalCode).toBe('MODEL_NOT_ALLOWED_FOR_PLAN');
      expect(eligibility.resolveEligibleDeployments).not.toHaveBeenCalled();
    });

    it('is not one outside the cost classes of the plan', async () => {
      const { route } = await harness();

      const models = dialled(
        await route({ ...FREE_PLAN, allowedCostClasses: ['FREE'], content: DRAW }),
      );

      expect(models).not.toContain(GEMINI_IMAGE);
      expect(models).not.toContain(OPENAI_IMAGE);
    });

    it('is not one a cost-class plan switched off, although its class is on the plan', async () => {
      const { route } = await harness();
      const classes = ['FREE', 'CHEAP', 'STANDARD', 'PREMIUM', 'ULTRA'];
      const plan = { ...FREE_PLAN, allowedCostClasses: classes, content: DRAW };

      expect(dialled(await route(plan))).toContain(GEMINI_IMAGE);
      const { route: routeOff } = await harness();
      const models = dialled(await routeOff({ ...plan, deniedModels: HIDE_GEMINI }));
      expect(models).not.toContain(GEMINI_IMAGE);
    });

    it('is allowed by a list that names it under its connector', async () => {
      const { route } = await harness();

      const routed = await route({
        modelAccessMode: 'ALLOW_LIST',
        allowedModels: ['GEMINI/gemini-nano-banana-2.1'],
        content: DRAW,
      });

      expect(dialled(routed)).toEqual([GEMINI_IMAGE]);
    });

    it('is never one that only bought credit opens', async () => {
      const { route } = await harness();

      const models = dialled(
        await route({ ...ALL, creditUnlockedModels: HIDE_GEMINI, content: DRAW }),
      );

      expect(models).not.toContain(GEMINI_IMAGE);
    });

    it('is checked too when the user picked a chat model that cannot draw and asked for a picture', async () => {
      const { route } = await harness();

      const turn = {
        ...ALL,
        routingMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'COHERE',
        forcedModel: 'command-r',
        content: DRAW,
      };
      const models = dialled(await route({ ...turn, creditUnlockedModels: HIDE_GEMINI }));

      expect(models[0]).toMatch(/^IMAGE_/u);
      expect(models).not.toContain(GEMINI_IMAGE);
    });

    it('stays the one the user picked, also when bought credit opens it', async () => {
      const { route } = await harness();

      const routed = await route({
        ...ALL,
        creditUnlockedModels: HIDE_OPENAI,
        routingMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'IMAGE_OPENAI',
        forcedModel: 'gpt-image-2.6-flare',
        content: DRAW,
      });

      expect(dialled(routed)[0]).toBe(OPENAI_IMAGE);
    });

    it('leaves a file request on its route: chat-service checks who writes the file', async () => {
      const { route } = await harness();

      const routed = await route({
        ...ALL,
        deniedModels: HIDE_GEMINI,
        content: 'create a PDF file with a packing list',
      });

      expect(routed.selectedProvider).toBe('FILE_GENERATION');
    });
  });
});
