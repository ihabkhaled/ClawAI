import type { PaygMeter } from '@claw/shared-entitlements';
import { ModelCostClass, PlanModelAccessMode } from '@claw/shared-types';
import { vi } from 'vitest';

import { LabModelRole } from '../../../../common/enums/lab-model-role.enum';
import { LAB_RUN_MAX_MODEL_CALLS, LAB_RUN_MAX_TOKENS } from '../../constants/lab-run.constants';
import type { LabCallAdmissionInput } from '../../types/lab-run.types';
import {
  bindLabRunStop,
  newLabRunState,
  runAsLabRun,
  runAsLabRunKeepingStandInPrices,
} from '../../utilities/lab-run.utility';
import { AccessControlService } from '../access-control.service';

const getEntitlements = vi.fn();
const isExposed = vi.fn();
const getCostClass = vi.fn();
const hasPublishedPrice = vi.fn();

vi.mock('../../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return {
      isExposed: (...args: unknown[]) => isExposed(...args),
      getCostClass: (...args: unknown[]) => getCostClass(...args),
      hasPublishedPrice: (...args: unknown[]) => hasPublishedPrice(...args),
    };
  }),
}));

vi.mock('@claw/shared-entitlements', async () => {
  const actual = await vi.importActual('@claw/shared-entitlements');
  return {
    ...actual,
    EntitlementsAdapter: vi.fn(function () {
      return { getEntitlements: (...args: unknown[]) => getEntitlements(...args) };
    }),
  };
});

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn().mockReturnValue({ AUTH_SERVICE_URL: 'http://auth:4001' }) },
}));

const entitlements = (overrides: Record<string, unknown> = {}) => ({
  userId: 'u1',
  role: 'USER',
  isAdmin: false,
  permissions: ['CHAT_USE'],
  plan: { id: 'p1', slug: 'pro', name: 'Pro', featureGates: {} },
  modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
  allowedCostClasses: [ModelCostClass.STANDARD],
  allowedModels: [],
  allowedProviders: [],
  quota: { dailyLimit: 50_000, used: 0, remaining: 50_000, unlimited: false },
  ...overrides,
});

const quota = (remaining: number): Record<string, unknown> => ({
  quota: { dailyLimit: remaining, used: 0, remaining, unlimited: false },
});

const unlimited = { quota: { dailyLimit: 0, used: 0, remaining: 0, unlimited: true } };

const target = { provider: 'GEMINI', model: 'gemini-2.5-flash', role: LabModelRole.ANSWER };

const call = (overrides: Partial<LabCallAdmissionInput> = {}): LabCallAdmissionInput => ({
  userId: 'u1',
  target,
  helper: false,
  promptTokens: 1_000,
  requestedMaxOutputTokens: 16_000,
  ...overrides,
});

const listEntry = (flags: Record<string, boolean>): Record<string, unknown> => ({
  modelAccessMode: PlanModelAccessMode.ALLOW_LIST,
  allowedModels: [
    {
      provider: target.provider,
      model: target.model,
      isAllowed: true,
      allowAsPrimary: true,
      allowAsFallback: true,
      allowAsJudge: true,
      allowInCompare: true,
      ...flags,
    },
  ],
});

/** Lets the queued `settle` continuation run. */
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('cloud models in the routing labs', () => {
  let service: AccessControlService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AccessControlService({} as unknown as PaygMeter);
    getEntitlements.mockResolvedValue(entitlements());
    isExposed.mockResolvedValue(true);
    getCostClass.mockResolvedValue(ModelCostClass.STANDARD);
    hasPublishedPrice.mockResolvedValue(true);
  });

  describe('assertCanUseLabModel', () => {
    const run = (): Promise<void> => service.assertCanUseLabModel('u1', target, 100);

    it('passes a model on the plan, exposed, priced and inside the quota', async () => {
      await expect(run()).resolves.toBeUndefined();
    });

    it('refuses a cost class outside the plan', async () => {
      getCostClass.mockResolvedValue(ModelCostClass.PREMIUM);

      await expect(run()).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
    });

    it('refuses when the cost class cannot be read', async () => {
      getCostClass.mockResolvedValue(null);

      await expect(run()).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
    });

    it('needs both chosen-model and compare access', async () => {
      getEntitlements.mockResolvedValue(entitlements(listEntry({ allowAsPrimary: false })));
      await expect(run()).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });

      getEntitlements.mockResolvedValue(entitlements(listEntry({ allowInCompare: false })));
      await expect(run()).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
    });

    it('asks a judge for judge access only, and still for exposure and price', async () => {
      const judge = { ...target, role: LabModelRole.JUDGE };
      getEntitlements.mockResolvedValue(
        entitlements(listEntry({ allowAsPrimary: false, allowInCompare: false })),
      );
      await expect(service.assertCanUseLabModel('u1', judge)).resolves.toBeUndefined();

      getEntitlements.mockResolvedValue(entitlements(listEntry({ allowAsJudge: false })));
      await expect(service.assertCanUseLabModel('u1', judge)).rejects.toMatchObject({
        code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
      });

      getEntitlements.mockResolvedValue(entitlements(listEntry({})));
      isExposed.mockResolvedValue(false);
      await expect(service.assertCanUseLabModel('u1', judge)).rejects.toMatchObject({
        code: 'MODEL_NOT_EXPOSED',
      });
    });

    it('refuses a model nobody exposed', async () => {
      isExposed.mockResolvedValue(false);

      await expect(run()).rejects.toMatchObject({ code: 'MODEL_NOT_EXPOSED' });
    });

    it('refuses a model with no published price of its own (a stand-in rate is not one)', async () => {
      hasPublishedPrice.mockResolvedValue(false);

      await expect(run()).rejects.toMatchObject({ code: 'PAYG_MODEL_UNPRICED', status: 402 });
    });

    it('asks no catalog price of Ollama Cloud, which chat does not meter either', async () => {
      hasPublishedPrice.mockResolvedValue(false);

      await expect(
        service.assertCanUseLabModel('u1', { ...target, provider: 'OLLAMA', model: 'glm-5.3' }),
      ).resolves.toBeUndefined();
      expect(hasPublishedPrice).not.toHaveBeenCalled();
    });

    it('refuses a prompt the token quota cannot cover', async () => {
      getEntitlements.mockResolvedValue(entitlements(quota(100)));

      await expect(run()).rejects.toMatchObject({ code: 'QUOTA_DAILY_EXCEEDED' });
    });

    it('fails closed when entitlements cannot be read', async () => {
      getEntitlements.mockRejectedValue(new Error('auth down'));

      await expect(run()).rejects.toMatchObject({ status: 503 });
    });

    it('leaves local runtimes and generation providers to their own gates', async () => {
      for (const provider of ['local-ollama', 'local-llamacpp', 'IMAGE_GEMINI']) {
        await service.assertCanUseLabModel('u1', { ...target, provider });
      }
      expect(getEntitlements).not.toHaveBeenCalled();
    });
  });

  describe('admitLabCall', () => {
    it('keeps a stand-in rate for Compare, Consensus and Escalation, which billed it before', async () => {
      hasPublishedPrice.mockResolvedValue(false);

      const admission = await runAsLabRunKeepingStandInPrices(() => service.admitLabCall(call()));

      expect(admission).toBeDefined();
      expect(hasPublishedPrice).not.toHaveBeenCalled();
    });

    it('still requires an own price in the labs that are new to cloud models', async () => {
      hasPublishedPrice.mockResolvedValue(false);

      await expect(runAsLabRun(() => service.admitLabCall(call()))).rejects.toMatchObject({
        code: 'PAYG_MODEL_UNPRICED',
      });
    });

    it('refuses a model outside the plan even when no entry check named it', async () => {
      getCostClass.mockResolvedValue(ModelCostClass.PREMIUM);

      await expect(runAsLabRun(() => service.admitLabCall(call()))).rejects.toMatchObject({
        code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
      });
    });

    it('checks a target once per run, and the quota on every call', async () => {
      await runAsLabRun(async () => {
        (await service.admitLabCall(call())).settle(10);
        (await service.admitLabCall(call())).settle(10);
      });

      expect(isExposed).toHaveBeenCalledTimes(1);
      expect(hasPublishedPrice).toHaveBeenCalledTimes(1);
      // one gate read for the target, then one quota read per call
      expect(getEntitlements).toHaveBeenCalledTimes(3);
    });

    it('does not plan-check a platform helper model, but still counts its tokens', async () => {
      getCostClass.mockResolvedValue(ModelCostClass.PREMIUM);
      getEntitlements.mockResolvedValue(entitlements(quota(2_000)));

      const admission = await runAsLabRun(() => service.admitLabCall(call({ helper: true })));

      expect(isExposed).not.toHaveBeenCalled();
      expect(admission.maxOutputTokens).toBe(1_000);
    });

    it('clamps the output to what the token quota has left', async () => {
      getEntitlements.mockResolvedValue(entitlements(quota(5_000)));

      const admission = await runAsLabRun(() => service.admitLabCall(call()));

      expect(admission.maxOutputTokens).toBe(4_000);
    });

    it('counts the calls still running, so parallel lanes cannot each spend the whole quota', async () => {
      getEntitlements.mockResolvedValue(entitlements(quota(20_000)));

      await runAsLabRun(async () => {
        const first = await service.admitLabCall(call());
        const second = await service.admitLabCall(call());

        expect(first.maxOutputTokens).toBe(16_000);
        // 20000 quota - 17000 held - 1000 prompt
        expect(second.maxOutputTokens).toBe(2_000);
        await expect(service.admitLabCall(call())).rejects.toMatchObject({
          code: 'QUOTA_DAILY_EXCEEDED',
        });
      });
    });

    it('keeps the quota hold until the usage write lands, then frees it', async () => {
      getEntitlements.mockResolvedValue(entitlements(quota(20_000)));
      let landed: () => void = () => {};
      const recorded = new Promise<void>((resolve) => {
        landed = resolve;
      });

      await runAsLabRun(async () => {
        (await service.admitLabCall(call())).settle(2_000, recorded);
        await flush();
        expect((await service.admitLabCall(call())).maxOutputTokens).toBe(2_000);
      });
      landed();
      await flush();

      // Only the second call's hold (3000) is still counted: 20000 - 3000 - 1000.
      const after = await runAsLabRun(() => service.admitLabCall(call()));
      expect(after.maxOutputTokens).toBe(16_000);
    });

    it('never lets one run pass its token ceiling', async () => {
      getEntitlements.mockResolvedValue(entitlements(unlimited));
      const state = newLabRunState();
      state.spentTokens = LAB_RUN_MAX_TOKENS - 3_000;

      await runAsLabRun(async () => {
        const last = await service.admitLabCall(call());
        expect(last.maxOutputTokens).toBe(2_000);
        last.settle(3_000);
        await flush();
        await expect(service.admitLabCall(call())).rejects.toMatchObject({
          code: 'LAB_RUN_BUDGET_EXHAUSTED',
        });
      }, state);
    });

    it('never lets one run pass its call ceiling', async () => {
      const state = newLabRunState();
      state.calls = LAB_RUN_MAX_MODEL_CALLS;

      await expect(runAsLabRun(() => service.admitLabCall(call()), state)).rejects.toMatchObject({
        code: 'LAB_RUN_BUDGET_EXHAUSTED',
      });
    });

    it('calls no further model once the run is stopped', async () => {
      let stopped = false;

      await runAsLabRun(async () => {
        bindLabRunStop(() => stopped);
        (await service.admitLabCall(call())).settle(0);
        stopped = true;
        await expect(service.admitLabCall(call())).rejects.toMatchObject({
          code: 'LAB_RUN_STOPPED',
        });
      });
    });

    it('counts a settle once, however many times it is called', async () => {
      const state = newLabRunState();

      await runAsLabRun(async () => {
        const admission = await service.admitLabCall(call());
        admission.settle(500);
        admission.settle(0);
        admission.settle(900);
      }, state);

      expect(state).toMatchObject({ calls: 1, spentTokens: 500, heldTokens: 0 });
    });

    it('keeps a local call open when entitlements cannot be read', async () => {
      getEntitlements.mockRejectedValue(new Error('auth down'));

      const admission = await runAsLabRun(() =>
        service.admitLabCall(call({ target: { ...target, provider: 'local-ollama' } })),
      );

      expect(admission.maxOutputTokens).toBe(16_000);
    });

    it('refuses a cloud call when entitlements cannot be read', async () => {
      getEntitlements.mockRejectedValue(new Error('auth down'));

      await expect(runAsLabRun(() => service.admitLabCall(call()))).rejects.toMatchObject({
        status: 503,
      });
    });
  });
});
