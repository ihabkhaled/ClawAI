import { vi } from 'vitest';
import { RequiredModality } from '@claw/shared-types';
import { ModalityFit } from '../../../common/enums/modality-fit.enum';
import { ModalityKind, RouterProvider } from '../../../generated/prisma';
import { CloudRouterEligibilityManager } from '../managers/cloud-router-eligibility.manager';
import { PlanRoutingAccessManager } from '../managers/plan-routing-access.manager';
import { type RoutingContext } from '../types/routing.types';
import {
  createDefaultSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../tunable-settings/__tests__/support/settings-reader.helper';
import type { CachedSettingsReader } from '@claw/shared-settings';

const baseContext: RoutingContext = { message: 'hello', threadId: 'thread-1' };

const row = (
  id: string,
  provider: RouterProvider,
  model: string,
  state = 'REQUIRES_VALIDATION',
) => ({
  id,
  provider,
  providerModelId: model,
  activationState: state,
});

// Production on 2026-09-19: 3 Gemini models ACTIVE, everything else awaiting
// validation, and admins had exposed Anthropic, OpenAI and Ollama models too.
const ROUTABLE = [
  row('g1', RouterProvider.GEMINI, 'models/gemini-3.6-flash', 'ACTIVE'),
  row('g2', RouterProvider.GEMINI, 'models/gemini-2.5-flash-lite', 'ACTIVE'),
  row('a1', RouterProvider.ANTHROPIC, 'claude-sonnet-5'),
  row('o1', RouterProvider.OPENAI, 'gpt-5.5'),
  row('o2', RouterProvider.OPENAI, 'gpt-4o-mini-tts'),
  row('l1', RouterProvider.OLLAMA, 'glm-5.2'),
];

const EXPOSED = new Set([
  'GEMINI/gemini-3.6-flash',
  'GEMINI/gemini-2.5-flash-lite',
  'ANTHROPIC/claude-sonnet-5',
  'OPENAI/gpt-5.5',
  'OLLAMA/glm-5.2',
]);

const build = (
  exposed: ReadonlySet<string> | null,
  routable = ROUTABLE,
  settings: CachedSettingsReader = createDefaultSettingsReader(),
) =>
  new CloudRouterEligibilityManager(
    {
      findRoutableForCloudRouting: vi.fn().mockResolvedValue(routable),
    } as never,
    { exposedChatModels: vi.fn().mockResolvedValue(exposed) } as never,
    settings,
  );

const providers = (list: Array<{ provider: string }>) =>
  [...new Set(list.map((d) => d.provider))].sort();

describe('CloudRouterEligibilityManager.resolveEligibleDeployments', () => {
  it('offers every provider an admin exposed a model for, not only the ACTIVE Gemini ones', async () => {
    const result = await build(EXPOSED).resolveEligibleDeployments(baseContext);

    expect(providers(result)).toEqual(['ANTHROPIC', 'GEMINI', 'OLLAMA', 'OPENAI']);
  });

  it('never offers a model the admin did not expose', async () => {
    const result = await build(EXPOSED).resolveEligibleDeployments(baseContext);

    expect(result.map((d) => d.id)).not.toContain('o2');
  });

  it('keeps only the models the user plan allows', async () => {
    const result = await build(EXPOSED).resolveEligibleDeployments({
      ...baseContext,
      allowedModels: ['ANTHROPIC/claude-sonnet-5', 'GEMINI/models/gemini-3.6-flash'],
      modelAccessAllowAll: false,
    });

    expect(result.map((d) => d.id).sort()).toEqual(['a1', 'g1']);
  });

  it('ignores the plan list for an ALLOW_ALL plan', async () => {
    const result = await build(EXPOSED).resolveEligibleDeployments({
      ...baseContext,
      allowedModels: [],
      modelAccessAllowAll: true,
    });

    expect(result).toHaveLength(5);
  });

  it('offers nothing to a restricted plan with an empty list', async () => {
    const result = await build(EXPOSED).resolveEligibleDeployments({
      ...baseContext,
      allowedModels: [],
      modelAccessAllowAll: false,
    });

    expect(result).toEqual([]);
  });

  it('drops a provider whose connector is unhealthy', async () => {
    const result = await build(EXPOSED).resolveEligibleDeployments({
      ...baseContext,
      connectorHealth: { OPENAI: false },
    });

    expect(providers(result)).not.toContain('OPENAI');
  });

  it('falls back to ACTIVE-only when connector-service cannot be read', async () => {
    const result = await build(null).resolveEligibleDeployments(baseContext);

    expect(result.map((d) => d.id).sort()).toEqual(['g1', 'g2']);
  });

  // Multimodal batch 8: the context's attachment needs reach the ranking.
  it('ranks by the attachment modalities chat-service sent', async () => {
    const withModalities = [
      {
        ...row('o1', RouterProvider.OPENAI, 'gpt-5.5', 'ACTIVE'),
        modalitiesIn: [ModalityKind.TEXT],
      },
      {
        ...row('g1', RouterProvider.GEMINI, 'models/gemini-3.6-flash'),
        modalitiesIn: [ModalityKind.TEXT, ModalityKind.VIDEO_INPUT],
      },
    ];
    const result = await build(EXPOSED, withModalities).resolveEligibleDeployments({
      ...baseContext,
      attachmentMimeTypes: ['video/mp4'],
      requiredModalities: [RequiredModality.VIDEO_INPUT],
      transformableModalities: [RequiredModality.VIDEO_INPUT],
    });

    expect(result.map((d) => [d.id, d.modalityFit])).toEqual([
      ['g1', ModalityFit.DIRECT],
      ['o1', ModalityFit.TRANSFORMED],
    ]);
  });

  it('returns an empty list when nothing qualifies, rather than throwing', async () => {
    const result = await build(EXPOSED, []).resolveEligibleDeployments(baseContext);

    expect(result).toEqual([]);
  });
});

// rule 76: the length of the router's candidate list is the `routing.cloudRouterMaxCandidates` setting.
// 40 ACTIVE models over three providers, so the cut (not the filters) decides how many come back.
describe('CloudRouterEligibilityManager candidate cut (routing.cloudRouterMaxCandidates)', () => {
  const PROVIDER_CYCLE = [RouterProvider.OPENAI, RouterProvider.ANTHROPIC, RouterProvider.GEMINI];
  const MANY = Array.from({ length: 40 }, (_, index) =>
    row(
      `m${String(index)}`,
      PROVIDER_CYCLE[index % PROVIDER_CYCLE.length] ?? RouterProvider.OPENAI,
      `model-${String(index)}`,
      'ACTIVE',
    ),
  );
  const KEY = 'routing.cloudRouterMaxCandidates';

  it('cuts at 30 with an empty table: the number the router prompt always had', async () => {
    const result = await build(null, MANY).resolveEligibleDeployments(baseContext);

    expect(result).toHaveLength(30);
  });

  it('cuts at the stored value, and a lower one keeps every provider in view', async () => {
    const settings = createSettingsReader(async () => [storedRow(KEY, '6')]);
    await settings.refresh();

    const result = await build(null, MANY, settings).resolveEligibleDeployments(baseContext);

    expect(result).toHaveLength(6);
    expect(providers(result)).toEqual(['ANTHROPIC', 'GEMINI', 'OPENAI']);
  });

  it('lists more models when the stored value is raised above 30', async () => {
    const settings = createSettingsReader(async () => [storedRow(KEY, '40')]);
    await settings.refresh();

    const result = await build(null, MANY, settings).resolveEligibleDeployments(baseContext);

    expect(result).toHaveLength(40);
  });

  it('gives the default, 30, and never throws when the settings table cannot be read', async () => {
    const settings = createSettingsReader(async () => {
      throw new Error('database unavailable');
    });
    await settings.refresh();

    const result = await build(null, MANY, settings).resolveEligibleDeployments(baseContext);

    expect(result).toHaveLength(30);
  });

  it('keeps a pool a caller asks for, so the substitute ranking is not cut by the setting', async () => {
    const settings = createSettingsReader(async () => [storedRow(KEY, '5')]);
    await settings.refresh();

    const result = await build(null, MANY, settings).resolveEligibleDeployments(baseContext, 200);

    expect(result).toHaveLength(40);
  });

  // Rule 51: the cut never decides whether a prompt fits a window (that is per picked model). What it must
  // keep is a first pick plus the three fallbacks the plan gate takes, hence the registry minimum of 5.
  it('registry minimum of 5 still leaves a first pick and three fallbacks', async () => {
    const settings = createSettingsReader(async () => [storedRow(KEY, '5')]);
    await settings.refresh();

    const result = await build(null, MANY, settings).resolveEligibleDeployments(baseContext);

    expect(result.length).toBeGreaterThanOrEqual(1 + 3);
  });
});

describe('CloudRouterEligibilityManager free plan price limit (ADR-162)', () => {
  // Output prices, micro-USD per million tokens.
  const PRICES: Record<string, number> = {
    'models/gemini-3.6-flash': 2_500_000,
    'models/gemini-2.5-flash-lite': 400_000,
    'claude-sonnet-5': 15_000_000,
    'gpt-5.5': 30_000_000,
    'glm-5.2': 0,
  };
  const buildPriced = (exposed: ReadonlySet<string> | null) =>
    new CloudRouterEligibilityManager(
      { findRoutableForCloudRouting: vi.fn().mockResolvedValue(ROUTABLE) } as never,
      { exposedChatModels: vi.fn().mockResolvedValue(exposed) } as never,
      createDefaultSettingsReader(),
      {
        buildChecker: vi.fn(
          async (cap: number | null | undefined) => (_provider: string, model: string) =>
            typeof cap === 'number' && (PRICES[model] ?? 0) > cap,
        ),
      } as never,
    );

  it('leaves out models above the limit, and offers the cheap and included ones', async () => {
    const result = await buildPriced(EXPOSED).resolveEligibleDeployments({
      ...baseContext,
      freeModelPriceCap: 5_000_000,
    });

    expect(result.map((d) => d.id).sort()).toEqual(['g1', 'g2', 'l1']);
  });

  it('offers everything exposed when the plan has no limit', async () => {
    const result = await buildPriced(EXPOSED).resolveEligibleDeployments(baseContext);

    expect(providers(result)).toEqual(['ANTHROPIC', 'GEMINI', 'OLLAMA', 'OPENAI']);
  });

  it('is exactly the old behaviour when no price service is wired in', async () => {
    const result = await build(EXPOSED).resolveEligibleDeployments({
      ...baseContext,
      freeModelPriceCap: 1,
    });

    expect(providers(result)).toEqual(['ANTHROPIC', 'GEMINI', 'OLLAMA', 'OPENAI']);
  });

  it('combines with the plan allow-list: a model must pass both', async () => {
    const result = await buildPriced(EXPOSED).resolveEligibleDeployments({
      ...baseContext,
      allowedModels: ['GEMINI/models/gemini-3.6-flash', 'ANTHROPIC/claude-sonnet-5'],
      modelAccessAllowAll: false,
      freeModelPriceCap: 5_000_000,
    });

    expect(result.map((d) => d.id)).toEqual(['g1']);
  });
});

describe('CloudRouterEligibilityManager cost-class plan (Free, Starter)', () => {
  const CLASSES: Record<string, string> = {
    'models/gemini-3.6-flash': 'STANDARD',
    'models/gemini-2.5-flash-lite': 'CHEAP',
    'claude-sonnet-5': 'PREMIUM',
    'gpt-5.5': 'ULTRA',
    'glm-5.2': 'FREE',
  };
  const resolveCostClasses = vi.fn(async (models: Array<{ provider: string; model: string }>) =>
    models.map((m) => ({ ...m, costClass: CLASSES[m.model] ?? null })),
  );
  const buildWithPlan = (exposed: ReadonlySet<string> | null) =>
    new CloudRouterEligibilityManager(
      { findRoutableForCloudRouting: vi.fn().mockResolvedValue(ROUTABLE) } as never,
      { exposedChatModels: vi.fn().mockResolvedValue(exposed) } as never,
      createDefaultSettingsReader(),
      undefined,
      new PlanRoutingAccessManager({ resolveCostClasses } as never),
    );
  const freePlan: RoutingContext = {
    ...baseContext,
    allowedModels: ['__CLAW_PLAN_DENY_ALL__'],
    allowedCostClasses: ['FREE', 'CHEAP', 'STANDARD'],
    modelAccessAllowAll: false,
  };

  it('offers the models in the plan classes instead of nothing', async () => {
    const result = await buildWithPlan(EXPOSED).resolveEligibleDeployments(freePlan);

    expect(result.map((d) => d.id).sort()).toEqual(['g1', 'g2', 'l1']);
  });

  it('asks for classes only of models that could be offered (exposed, never the TTS model)', async () => {
    resolveCostClasses.mockClear();
    await buildWithPlan(EXPOSED).resolveEligibleDeployments(freePlan);

    const asked = resolveCostClasses.mock.calls[0]?.[0].map((m) => m.model) ?? [];
    expect(asked).not.toContain('gpt-4o-mini-tts');
    expect(asked).toHaveLength(5);
  });
});

describe('CloudRouterEligibilityManager.rankDecisionByModalityFit', () => {
  const vision = {
    ...row('g1', RouterProvider.GEMINI, 'models/gemini-3.6-flash', 'ACTIVE'),
    modalitiesIn: [ModalityKind.TEXT, ModalityKind.IMAGE_INPUT],
  };
  const textOnly = {
    ...row('l1', RouterProvider.OLLAMA, 'glm-5.2'),
    modalitiesIn: [ModalityKind.TEXT],
  };
  const decision = {
    selectedProvider: 'local-ollama',
    selectedModel: 'glm-5.2',
    routingMode: 'AUTO',
    confidence: 0.8,
    reasonTags: ['auto', 'ollama_router'],
    privacyClass: 'local',
    costClass: 'free',
    fallbackChain: [{ provider: 'GEMINI', model: 'models/gemini-3.6-flash' }],
  } as never;
  const imageTurn: RoutingContext = {
    ...baseContext,
    requiredModalities: [RequiredModality.IMAGE_INPUT],
    transformableModalities: [RequiredModality.IMAGE_INPUT],
  };

  it('moves a capable fallback ahead of a local model that cannot see the image, keeping both', async () => {
    const result = await build(EXPOSED, [vision, textOnly]).rankDecisionByModalityFit(
      decision,
      imageTurn,
    );

    expect(result.selectedProvider).toBe('GEMINI');
    expect(result.fallbackChain).toEqual([{ provider: 'local-ollama', model: 'glm-5.2' }]);
    expect(result.reasonTags).toEqual(
      expect.arrayContaining(['modalityFit:direct', 'modality_fit_reranked']),
    );
  });

  it('returns the decision untouched and reads nothing when the turn has no attachments', async () => {
    const find = vi.fn();
    const manager = new CloudRouterEligibilityManager(
      { findRoutableForCloudRouting: find } as never,
      { exposedChatModels: vi.fn() } as never,
      createDefaultSettingsReader(),
    );

    expect(await manager.rankDecisionByModalityFit(decision, baseContext)).toBe(decision);
    expect(find).not.toHaveBeenCalled();
  });
});
