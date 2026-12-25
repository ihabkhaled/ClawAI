import { HttpStatus } from '@nestjs/common';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { BillingErrorCode, PaygSurface, UserRole } from '@claw/shared-types';

import { PaygRejectionException } from '../../../../common/errors';
import { type AuthRepository } from '../../../auth/repositories/auth.repository';
import { type PlansRepository } from '../../../plans/repositories/plans.repository';
import { type QuotaService } from '../../../quota/services/quota.service';
import { type SystemSettingService } from '../../../system-settings/services/system-setting.service';
import { type ConnectorPolicyClient } from '../../clients/connector-policy.client';
import { CreditPlanCeilingService } from '../../services/credit-plan-ceiling.service';
import { type CreditReserveInput } from '../../types/credit.types';
import { CreditReservationManager } from '../credit-reservation.manager';

// The plan's monthly usage limit on calls that take no credit hold (REQ-QUOTA-001). Real manager and real
// ceiling service: a call the platform pays is refused at the limit, everything free on purpose is not.

const CEILING = 5_000_000;

describe('CreditReservationManager: plan monthly limit on calls with no credit hold', () => {
  let settings: { isEnabled: Mock; get: Mock };
  let users: { findUserById: Mock };
  let policy: { getPolicy: Mock };
  let plans: { findEffectiveForUser: Mock; findDefault: Mock; findActiveTrialState: Mock };
  let quota: { isProviderCostReached: Mock };
  let usage: { findOpenPaygReservation: Mock; createReservation: Mock };
  let freeAllowance: { resolvePolicy: Mock };
  let planLimits: { resolve: Mock };
  let grants: { ensureCurrentPeriod: Mock };
  let manager: CreditReservationManager;

  const input = (over: Partial<CreditReserveInput> = {}): CreditReserveInput => ({
    userId: 'user-1',
    requestId: 'req-1',
    provider: 'OPENAI',
    model: 'gpt-image-1',
    surface: PaygSurface.IMAGE,
    workflow: null,
    promptTokens: 10,
    cachedPromptTokens: 0,
    requestedMaxOutputTokens: 100,
    ...over,
  });

  /** `metering` off is the kill switch; `metered` false is a connector nobody bills in credit. */
  const mode = (metering: boolean, metered = false): void => {
    settings.isEnabled.mockResolvedValue(metering);
    policy.getPolicy.mockResolvedValue({ OPENAI: metered });
  };

  beforeEach(() => {
    settings = { isEnabled: vi.fn(), get: vi.fn().mockResolvedValue(null) };
    users = { findUserById: vi.fn().mockResolvedValue({ role: UserRole.USER }) };
    policy = { getPolicy: vi.fn() };
    plans = {
      findActiveTrialState: vi.fn().mockResolvedValue(null),
      findEffectiveForUser: vi
        .fn()
        .mockResolvedValue({ monthlyProviderCostCeilingMicroUsd: BigInt(CEILING) }),
      findDefault: vi.fn().mockResolvedValue(null),
    };
    quota = { isProviderCostReached: vi.fn().mockResolvedValue(true) };
    usage = {
      findOpenPaygReservation: vi.fn().mockResolvedValue(null),
      createReservation: vi.fn(),
    };
    // A wallet holding only the plan's grant: no bought credit, so the limit refuses.
    grants = {
      ensureCurrentPeriod: vi.fn().mockResolvedValue({
        wallet: { grantMicroUsd: 9n, purchasedMicroUsd: 0n, reservedMicroUsd: 0n },
      }),
    };
    freeAllowance = { resolvePolicy: vi.fn().mockResolvedValue(null) };
    planLimits = { resolve: vi.fn().mockResolvedValue(null) };
    const ceiling = new CreditPlanCeilingService(
      plans as unknown as PlansRepository,
      quota as unknown as QuotaService,
      {} as never,
    );
    manager = new CreditReservationManager(
      {} as never,
      {} as never,
      grants as never,
      {} as never,
      policy as unknown as ConnectorPolicyClient,
      settings as unknown as SystemSettingService,
      usage as never,
      users as unknown as AuthRepository,
      {} as never,
      {} as never,
      freeAllowance as never,
      {} as never,
      {} as never,
      planLimits as never,
      {} as never,
      {} as never,
      ceiling,
    );
  });

  const expectRefused = async (call: Promise<unknown>): Promise<void> => {
    const error = await call.then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(PaygRejectionException);
    const refusal = error as PaygRejectionException;
    // PaygMeter reads any status but 402 as an outage.
    expect(refusal.getStatus()).toBe(HttpStatus.PAYMENT_REQUIRED);
    expect(refusal.code).toBe(BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED);
  };

  describe.each([
    ['the metering switch off', false],
    ['a connector not billed in credit', true],
  ])('with %s', (_label, metering) => {
    beforeEach(() => mode(metering));

    it.each([
      PaygSurface.CHAT,
      PaygSurface.IMAGE,
      PaygSurface.VIDEO,
      PaygSurface.TTS,
      PaygSurface.TRANSCRIPTION,
      PaygSurface.TRANSCRIPTION_READ,
      PaygSurface.ROUTING,
      PaygSurface.CODING_AGENT,
    ])('refuses a subscriber at the limit on %s', async (surface) => {
      await expectRefused(manager.reserve(input({ surface })));
      expect(quota.isProviderCostReached).toHaveBeenCalledWith('user-1', BigInt(CEILING));
      expect(freeAllowance.resolvePolicy).not.toHaveBeenCalled();
    });

    it('lets a subscriber under the limit through', async () => {
      quota.isProviderCostReached.mockResolvedValue(false);
      // Video is recorded (see below); a chat answer is recorded by the quota finalize instead.
      await expect(manager.reserve(input({ surface: PaygSurface.CHAT }))).resolves.toMatchObject({
        metered: false,
      });
    });

    it('never stops an administrator', async () => {
      users.findUserById.mockResolvedValue({ role: UserRole.ADMIN });
      await expect(manager.reserve(input())).resolves.toMatchObject({ metered: false });
      expect(quota.isProviderCostReached).not.toHaveBeenCalled();
    });

    it('never asks for a provider on the operator hardware', async () => {
      await expect(manager.reserve(input({ provider: 'LLAMACPP' }))).resolves.toMatchObject({
        metered: false,
      });
      expect(quota.isProviderCostReached).not.toHaveBeenCalled();
    });

    it.each(['OLLAMA', 'OLLAMA_CLOUD'])(
      'counts Ollama cloud, which takes no credit hold, toward the limit (%s)',
      async (provider) => {
        await expectRefused(manager.reserve(input({ provider })));
      },
    );

    it('never stops a Threads call, which the plan Threads allowance limits', async () => {
      await expect(
        manager.reserve(input({ surface: PaygSurface.THREADS, threadJobBudgetId: 'budget-1' })),
      ).resolves.toMatchObject({ metered: false });
      expect(quota.isProviderCostReached).not.toHaveBeenCalled();
    });

    it('refuses the call when the spend cannot be read', async () => {
      quota.isProviderCostReached.mockRejectedValue(new Error('database down'));
      await expect(manager.reserve(input())).rejects.toThrow('database down');
    });
  });

  // The entitlements read falls back to the default plan, so the chat gate refuses on it. A direct retry or a
  // reading must not be let through by reading no plan at all.
  it('uses the default plan when no assignment is in force, as the entitlements read does', async () => {
    mode(false);
    plans.findEffectiveForUser.mockResolvedValue(null);
    plans.findDefault.mockResolvedValue({ monthlyProviderCostCeilingMicroUsd: BigInt(CEILING) });
    await expectRefused(manager.reserve(input()));
    expect(quota.isProviderCostReached).toHaveBeenCalledWith('user-1', BigInt(CEILING));
  });

  // A platform-paid picture, clip or voice has no other usage row: the hold writes its cost record.
  it.each([false, true])(
    'records a platform-paid media call with no money held (credit billing %s)',
    async (metering) => {
      mode(metering);
      quota.isProviderCostReached.mockResolvedValue(false);
      usage.createReservation.mockResolvedValue({});
      Object.assign(usage, { findOpenPlatformReservation: vi.fn().mockResolvedValue(null) });
      Object.assign(manager, {
        rates: {
          findRate: vi
            .fn()
            .mockResolvedValue({ isPriced: true, rates: { videoPerUnitMicroUsd: 1 } }),
        },
      });

      await expect(
        manager.reserve(input({ surface: PaygSurface.VIDEO, videoSeconds: 4 })),
      ).resolves.toMatchObject({ metered: true, heldMicroUsd: 0 });

      expect(usage.createReservation.mock.calls[0]?.[0]).toMatchObject({
        input: { isPayg: false, creditGrantMicroUsd: 0n, creditPurchasedMicroUsd: 0n },
      });
    },
  );

  // The router pays Ollama cloud for its own calls: the same row and the same cost under either name.
  it.each(['OLLAMA', 'OLLAMA_CLOUD'])(
    'records a router call to %s at its price',
    async (provider) => {
      mode(true);
      quota.isProviderCostReached.mockResolvedValue(false);
      usage.createReservation.mockResolvedValue({});
      planLimits.resolve.mockRejectedValue(new Error('per-call limits are not for this provider'));
      Object.assign(usage, { findOpenPlatformReservation: vi.fn().mockResolvedValue(null) });
      Object.assign(manager, {
        rates: {
          findRate: vi.fn().mockResolvedValue({
            isPriced: true,
            rates: { inputPerMillionMicroUsd: 1_000_000, outputPerMillionMicroUsd: 2_000_000 },
          }),
        },
      });
      await manager.reserve(
        input({
          provider,
          surface: PaygSurface.ROUTING,
          promptTokens: 1_000,
          requestedMaxOutputTokens: 100,
        }),
      );
      expect(usage.createReservation.mock.calls[0]?.[0]).toMatchObject({
        input: { isPayg: false, estimatedCostMicroUsd: 1_200n, creditPurchasedMicroUsd: 0n },
      });
    },
  );

  it('records nothing and refuses nothing for a media model with no price', async () => {
    mode(false);
    quota.isProviderCostReached.mockResolvedValue(false);
    Object.assign(manager, { rates: { findRate: vi.fn().mockResolvedValue(null) } });
    await expect(manager.reserve(input({ surface: PaygSurface.VIDEO }))).resolves.toMatchObject({
      metered: false,
    });
    expect(usage.createReservation).not.toHaveBeenCalled();
  });

  it('refuses a call billed in credit at the limit when only the plan grant is left', async () => {
    mode(true, true);
    Object.assign(manager, {
      threadBudgets: { spendCeilingMicroUsd: vi.fn().mockResolvedValue(undefined) },
      rates: {
        findRate: vi.fn().mockResolvedValue({ isPriced: true, rates: { imagePerUnitMicroUsd: 1 } }),
      },
    });
    await expectRefused(manager.reserve(input()));
    expect(usage.createReservation).not.toHaveBeenCalled();
  });

  it('does not refuse a fixed-price call at the limit while nobody is charged credit', async () => {
    mode(false);
    await expect(
      manager.reserve(
        input({
          provider: 'CLAW_LIVE',
          surface: PaygSurface.LIVE_INTELLIGENCE,
          promptTokens: 0,
          fixedCostMicroUsd: 50_000,
        }),
      ),
    ).resolves.toMatchObject({ metered: false, reason: 'METERING_DISABLED' });
  });
});
