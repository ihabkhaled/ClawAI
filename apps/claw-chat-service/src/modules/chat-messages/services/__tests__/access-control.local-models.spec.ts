import type { PaygMeter } from '@claw/shared-entitlements';
import { ModelCostClass, PlanModelAccessMode } from '@claw/shared-types';
import { vi } from 'vitest';

import { LabModelRole } from '../../../../common/enums/lab-model-role.enum';
import { LocalRuntimeModelsClient } from '../../clients/local-runtime-models.client';
import { ModelExposureClient } from '../../clients/model-exposure.client';
import { costClassKey } from '../../utilities/model-cost-class-key.utility';
import { AccessControlService } from '../access-control.service';

const { httpRequest, getEntitlements } = vi.hoisted(() => ({
  httpRequest: vi.fn(),
  getEntitlements: vi.fn(),
}));

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest,
}));
vi.mock('@claw/shared-entitlements', async () => ({
  ...(await vi.importActual('@claw/shared-entitlements')),
  EntitlementsAdapter: vi.fn(function () {
    return { getEntitlements: (...args: unknown[]) => getEntitlements(...args) };
  }),
}));
vi.mock('../../../../common/utilities', () => ({
  buildInterServiceAuthHeader: vi.fn(() => 'Service t'),
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      AUTH_SERVICE_URL: 'http://auth:4001',
      ROUTING_SERVICE_URL: 'http://routing:4004',
      CONNECTOR_SERVICE_URL: 'http://connector:4003',
      OLLAMA_SERVICE_URL: 'http://ollama:4008',
      LLAMACPP_SERVICE_URL: 'http://llamacpp:4017',
    }),
  },
}));

const INSTALLED_OLLAMA = {
  models: [
    { name: 'gemma3', tag: '4b' },
    { name: 'llama3.2', tag: 'latest' },
    { name: 'kimi-k2.6', tag: 'cloud' },
  ],
};
const INSTALLED_LLAMACPP = { models: [{ modelKey: 'phi-4-mini:Q4_K_M' }] };

let localClass: ModelCostClass | null = ModelCostClass.FREE;
let runtimeUp = true;
const costProviders: string[] = [];

const route = async (request: { url: string; body?: unknown }): Promise<unknown> => {
  const { url } = request;
  if (url.includes('/internal/ollama/installed-models')) {
    return runtimeUp
      ? { ok: true, status: 200, data: INSTALLED_OLLAMA }
      : { ok: false, status: 502, data: {} };
  }
  if (url.includes('/internal/llamacpp/loaded-snapshot')) {
    return { ok: true, status: 200, data: INSTALLED_LLAMACPP };
  }
  if (url.includes('/internal/connectors/models/validate-exposed')) {
    // The registry has no row for any local runtime, as in production.
    return { ok: true, status: 200, data: { valid: [] } };
  }
  if (url.endsWith('/internal/router-models/costs/classes')) {
    const { models } = request.body as { models: Array<{ provider: string; model: string }> };
    costProviders.push(...models.map((m) => m.provider));
    return {
      ok: true,
      status: 200,
      data: models.map((m) => ({
        ...m,
        costClass: m.provider === 'OLLAMA' || m.provider === 'LLAMACPP' ? localClass : null,
      })),
    };
  }
  if (url.includes('/internal/router-models/costs/')) {
    const provider = decodeURIComponent(url.split('/costs/')[1]?.split('/')[0] ?? '');
    costProviders.push(provider);
    const known = provider === 'OLLAMA' || provider === 'LLAMACPP';
    return {
      ok: true,
      status: 200,
      data: { costClass: localClass ?? 'STANDARD', isPriced: known && localClass !== null },
    };
  }
  throw new Error(`unexpected ${url}`);
};

const entitlements = (overrides: Record<string, unknown> = {}) => ({
  userId: 'u1',
  role: 'USER',
  isAdmin: false,
  permissions: [],
  plan: { id: 'p1', slug: 'free', name: 'Free', featureGates: {} },
  modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
  allowedCostClasses: [ModelCostClass.FREE, ModelCostClass.CHEAP],
  allowedModels: [],
  allowedProviders: [],
  quota: { dailyLimit: 50000, used: 0, remaining: 50000, unlimited: false },
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  ModelExposureClient.invalidateAll();
  LocalRuntimeModelsClient.invalidateAll();
  localClass = ModelCostClass.FREE;
  runtimeUp = true;
  costProviders.length = 0;
  httpRequest.mockImplementation(route);
  getEntitlements.mockResolvedValue(entitlements());
});

describe('whether a local pick is offered', () => {
  const exposure = new ModelExposureClient();

  it.each([
    ['local-ollama', 'gemma3:4b', true],
    ['local-ollama', 'llama3.2', true],
    ['local-ollama', 'llama3.2:latest', true],
    ['local-llamacpp', 'phi-4-mini:Q4_K_M', true],
    ['local-ollama', 'gemma3', false],
    ['local-ollama', 'mistral:7b', false],
    ['local-ollama', 'kimi-k2.6:cloud', false],
    ['local-ollama', 'phi-4-mini:Q4_K_M', false],
    ['local-llamacpp', 'gemma3:4b', false],
    ['OPENAI', 'gemma3:4b', false],
    ['OLLAMA', 'gemma3:4b', false],
    ['LOCAL-OLLAMA', 'gemma3:4b', false],
  ])('%s %s -> %s', async (provider, model, expected) => {
    await expect(exposure.isExposed(provider, model)).resolves.toBe(expected);
  });

  it('offers nothing when the runtime does not answer, and does not remember the failure', async () => {
    runtimeUp = false;
    await expect(exposure.isExposed('local-ollama', 'gemma3:4b')).resolves.toBe(false);
    runtimeUp = true;
    await expect(exposure.isExposed('local-ollama', 'gemma3:4b')).resolves.toBe(true);
  });
});

describe('which local models are available', () => {
  const service = new AccessControlService({} as unknown as PaygMeter);

  it('lists what runs on this server and never a cloud-forwarding tag', async () => {
    await expect(service.listLocalModels()).resolves.toEqual({
      privacyFirstAvailable: true,
      models: [
        { provider: 'local-ollama', model: 'gemma3:4b' },
        { provider: 'local-ollama', model: 'llama3.2:latest' },
        { provider: 'local-llamacpp', model: 'phi-4-mini:Q4_K_M' },
      ],
    });
  });

  it('offers privacy-first by the rule routing uses: a local Ollama model, not llama.cpp', async () => {
    runtimeUp = false;

    await expect(service.listLocalModels()).resolves.toEqual({
      privacyFirstAvailable: false,
      models: [{ provider: 'local-llamacpp', model: 'phi-4-mini:Q4_K_M' }],
    });
  });
});

describe('a hand-picked local model and the plan', () => {
  const service = new AccessControlService({} as unknown as PaygMeter);
  const send = (provider: string, model: string): Promise<unknown> =>
    service.assertCanSendMessage('u1', { provider, model });

  it('is allowed on a cost-class plan, its class asked under the OLLAMA catalog name', async () => {
    await expect(send('local-ollama', 'gemma3:4b')).resolves.toBeDefined();
    await expect(send('local-llamacpp', 'phi-4-mini:Q4_K_M')).resolves.toBeDefined();

    expect(costProviders).toEqual(['OLLAMA', 'LLAMACPP']);
  });

  it('is refused when its cost class is not on the plan', async () => {
    localClass = ModelCostClass.PREMIUM;

    await expect(send('local-ollama', 'gemma3:4b')).rejects.toMatchObject({
      code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
    });
  });

  it('is refused when it is not installed, on every plan, administrators included', async () => {
    getEntitlements.mockResolvedValue(entitlements({ isAdmin: true }));

    await expect(send('local-ollama', 'mistral:7b')).rejects.toMatchObject({
      code: 'MODEL_NOT_EXPOSED',
    });
    await expect(send('local-ollama', 'kimi-k2.6:cloud')).rejects.toMatchObject({
      code: 'MODEL_NOT_EXPOSED',
    });
  });

  it('is refused on a list plan that does not name it', async () => {
    getEntitlements.mockResolvedValue(
      entitlements({
        modelAccessMode: PlanModelAccessMode.ALLOW_LIST,
        allowedModels: [{ provider: 'OLLAMA', model: 'gemma3:4b', isAllowed: true }],
      }),
    );

    await expect(send('local-ollama', 'gemma3:4b')).rejects.toMatchObject({
      code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
    });
  });

  it('checks a local lab pick the same way, and a local judge pick as a judge', async () => {
    await expect(
      service.assertCanUsePickedLocalModel('u1', {
        provider: 'local-ollama',
        model: 'gemma3:4b',
        role: LabModelRole.JUDGE,
      }),
    ).resolves.toBeUndefined();
    await expect(
      service.assertCanUsePickedLocalModel('u1', {
        provider: 'local-ollama',
        model: 'mistral:7b',
        role: LabModelRole.ANSWER,
      }),
    ).rejects.toMatchObject({ code: 'MODEL_NOT_EXPOSED' });
  });

  it('tells the picker exactly what a send would do', async () => {
    const entries = await service.listModelAccess('u1', [
      { provider: 'local-ollama', model: 'gemma3:4b' },
      { provider: 'local-ollama', model: 'mistral:7b' },
      { provider: 'local-ollama', model: 'kimi-k2.6:cloud' },
      { provider: 'local-llamacpp', model: 'phi-4-mini:Q4_K_M' },
    ]);

    expect(entries.map((entry) => entry.allowed)).toEqual([true, false, false, true]);
    expect(entries[0]?.costClass).toBe(ModelCostClass.FREE);
    expect(costClassKey('OLLAMA', 'gemma3:4b')).not.toBe(costClassKey('local-ollama', 'gemma3:4b'));
  });
});
