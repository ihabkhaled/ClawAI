import { ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { FeatureAccessState, Permission } from '@claw/shared-types';
import { type CachedSettingsReader } from '@claw/shared-settings';
import { describe, expect, it, vi } from 'vitest';

import { SerializationRetryExhaustedError } from '../../../entitlements/utilities/serializable-retry.utility';
import { authSettingsRegistry } from '../../../tunable-settings/settings/auth.settings';
import {
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { ThreadCallReserveOutcome } from '../../enums/thread-call-reserve-outcome.enum';
import { ThreadJobBudgetCloseStatus } from '../../enums/thread-job-budget-close-status.enum';
import { ThreadJobBudgetService } from '../thread-job-budget.service';

// The cap is the setting auth.threadFreeRefundsPerDay (ADR-296): its default is the old constant, 5.
const THREAD_FREE_REFUNDS_PER_DAY = authSettingsRegistry.settings.threadFreeRefundsPerDay.default;

describe('ThreadJobBudgetService', () => {
  const entitlements = {
    getEnforcedForUser: vi.fn(),
  };
  const featureUsage = {
    reserve: vi.fn(),
    settle: vi.fn(),
  };
  const allowance = { reserve: vi.fn() };
  const repository = {
    findByRequest: vi.fn(),
    create: vi.fn(),
    reserveCall: vi.fn(),
    settleCall: vi.fn(),
    releaseCall: vi.fn(),
    get: vi.fn(),
    close: vi.fn(),
  };
  const credit = { release: vi.fn() };
  const freeMeter = {
    chargedMicroUsd: vi.fn(),
    refundFinishedCalls: vi.fn(),
    countRefundsSince: vi.fn(),
  };

  // An empty settings table by default: every key serves its registry default.
  function build(settings: CachedSettingsReader = createSettingsReader()): ThreadJobBudgetService {
    return new ThreadJobBudgetService(
      entitlements as never,
      featureUsage as never,
      repository as never,
      credit as never,
      freeMeter as never,
      allowance as never,
      settings,
    );
  }

  function reset(): void {
    vi.resetAllMocks();
    entitlements.getEnforcedForUser.mockResolvedValue({
      isAdmin: false,
      permissions: [Permission.THREAD_GENERATION_USE],
      featureAccess: { THREAD_GENERATION: FeatureAccessState.ENABLED },
      plan: { id: 'plan-1' },
    });
    allowance.reserve.mockResolvedValue({ allowed: true, reservationId: 'feature-reservation' });
    featureUsage.settle.mockResolvedValue(undefined);
    credit.release.mockResolvedValue(undefined);
    freeMeter.chargedMicroUsd.mockResolvedValue(0n);
    freeMeter.refundFinishedCalls.mockResolvedValue(0n);
    freeMeter.countRefundsSince.mockResolvedValue(0);
    repository.findByRequest.mockResolvedValue(null);
    repository.create.mockResolvedValue({
      id: 'budget-1',
      userId: 'user-1',
      requestId: 'request-1',
      capMicroUsd: 1_000_000n,
      status: 'ACTIVE',
      featureReservationIds: ['feature-reservation'],
    });
  }

  it('holds one Thread allowance run per job, and never a research, judge or critic run', async () => {
    reset();

    const result = await build().reserve({
      userId: 'user-1',
      requestId: 'request-1',
      capMicroUsd: 1_000_000n,
    });

    expect(result.id).toBe('budget-1');
    expect(allowance.reserve.mock.calls).toEqual([
      [{ userId: 'user-1', planId: 'plan-1', requestId: 'request-1:THREAD_GENERATION' }],
    ]);
    expect(featureUsage.reserve).not.toHaveBeenCalled();
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ featureReservationIds: ['feature-reservation'] }),
    );
    expect(featureUsage.settle).not.toHaveBeenCalled();
  });

  it('refuses users without the Threads generation permission before reserving usage', async () => {
    reset();
    entitlements.getEnforcedForUser.mockResolvedValue({
      isAdmin: false,
      permissions: [],
      plan: {},
    });

    await expect(
      build().reserve({ userId: 'user-1', requestId: 'request-1', capMicroUsd: 0n }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(allowance.reserve).not.toHaveBeenCalled();
    expect(repository.create).not.toHaveBeenCalled();
  });

  describe('feature access', () => {
    const attempt = (): Promise<unknown> =>
      build()
        .reserve({ userId: 'user-1', requestId: 'request-1', capMicroUsd: 1_000_000n })
        .catch((error: unknown) => error);
    const account = (overrides: object): void => {
      entitlements.getEnforcedForUser.mockResolvedValue({
        isAdmin: false,
        permissions: [Permission.THREAD_GENERATION_USE],
        featureAccess: { THREAD_GENERATION: FeatureAccessState.ENABLED },
        plan: { id: 'plan-1' },
        ...overrides,
      });
    };
    const body = async (): Promise<unknown> =>
      ((await attempt()) as ForbiddenException).getResponse();

    it('says "not permitted" when the role denies it, even on a plan that locks it', async () => {
      reset();
      account({
        permissions: [],
        featureAccess: { THREAD_GENERATION: FeatureAccessState.LOCKED },
      });

      await expect(body()).resolves.toMatchObject({
        code: 'FEATURE_NOT_PERMITTED',
        feature: 'THREAD_GENERATION',
        featureState: 'HIDDEN',
        reason: 'ROLE',
      });
      expect(allowance.reserve).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
    });

    it.each([
      [{ THREAD_GENERATION: FeatureAccessState.LOCKED }, 'LOCKED', 'PLAN_LOCKED'],
      [{ THREAD_GENERATION: FeatureAccessState.HIDDEN }, 'HIDDEN', 'PLAN_HIDDEN'],
      [{}, 'HIDDEN', 'PLAN_HIDDEN'],
      [undefined, 'HIDDEN', 'PLAN_HIDDEN'],
    ])('says "not in plan" for %j', async (featureAccess, featureState, reason) => {
      reset();
      account({ featureAccess });

      await expect(body()).resolves.toMatchObject({
        code: 'FEATURE_NOT_IN_PLAN',
        featureState,
        reason,
      });
      expect(allowance.reserve).not.toHaveBeenCalled();
    });

    it('allows an administrator, who is only observed (no plan is passed on)', async () => {
      reset();
      account({
        isAdmin: true,
        permissions: [],
        featureAccess: undefined,
        plan: { id: 'admin-unlimited' },
      });
      allowance.reserve.mockResolvedValue({ allowed: true, reservationId: null });

      await expect(attempt()).resolves.toMatchObject({ id: 'budget-1' });
      expect(allowance.reserve).toHaveBeenCalledWith(expect.objectContaining({ planId: null }));
    });

    it('lets a running job re-open its own budget after the feature is switched off', async () => {
      reset();
      account({ featureAccess: { THREAD_GENERATION: FeatureAccessState.HIDDEN } });
      const existing = { id: 'budget-1', capMicroUsd: 1_000_000n, status: 'ACTIVE' };
      repository.findByRequest.mockResolvedValue(existing);

      await expect(attempt()).resolves.toEqual(existing);
    });

    it.each([
      [
        { reason: 'FEATURE_TRIAL_EXHAUSTED', used: 5, limit: 5, window: 'MONTH' },
        'Your plan allows 5 Thread generations a month, and 5 are used or held by a generation that is still running. It renews on the first day of the next month (UTC), and frees up sooner if the running generation ends or fails on our side.',
      ],
      [
        { reason: 'FEATURE_TRIAL_EXHAUSTED', used: 1, limit: 1, window: 'LIFETIME' },
        'Your plan allows 1 Thread generation for the life of the account, and 1 is used or held by a generation that is still running. It frees up only if the running generation ends or fails on our side.',
      ],
      [
        { reason: 'FEATURE_DISABLED', used: 0, limit: 0, window: 'MONTH' },
        'Your plan allows no Thread generations a month.',
      ],
      [
        { reason: 'FEATURE_DISABLED', used: 0, limit: 0, window: 'LIFETIME' },
        'Your plan allows no Thread generations.',
      ],
    ])('refuses with the allowance and its sentence: %j', async (refusal, message) => {
      reset();
      allowance.reserve.mockResolvedValue({ allowed: false, ...refusal });

      await expect(body()).resolves.toMatchObject({
        code: 'THREAD_ALLOWANCE_UNAVAILABLE',
        feature: 'THREAD_GENERATION',
        message,
        ...refusal,
      });
      expect(repository.create).not.toHaveBeenCalled();
    });
  });

  it('releases the allowance hold when the budget row cannot be written (D4)', async () => {
    reset();
    repository.create.mockRejectedValue(new Error('db down'));

    await expect(
      build().reserve({ userId: 'user-1', requestId: 'request-1', capMicroUsd: 5n }),
    ).rejects.toThrow('db down');
    expect(featureUsage.settle.mock.calls).toEqual([['feature-reservation', 'RELEASE']]);
  });

  it('surfaces the original error when the release fails too', async () => {
    reset();
    repository.create.mockRejectedValue(new Error('db down'));
    featureUsage.settle.mockRejectedValueOnce(new Error('release failed'));

    await expect(
      build().reserve({ userId: 'user-1', requestId: 'request-1', capMicroUsd: 5n }),
    ).rejects.toThrow('db down');
    expect(featureUsage.settle).toHaveBeenCalledTimes(1);
  });

  it('writes no budget when the allowance lookup itself throws', async () => {
    reset();
    allowance.reserve.mockRejectedValueOnce(new Error('policy store down'));

    await expect(
      build().reserve({ userId: 'user-1', requestId: 'request-1', capMicroUsd: 5n }),
    ).rejects.toThrow('policy store down');
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('adopts the winner of a parallel create with the same key and keeps the shared holds', async () => {
    reset();
    const winner = {
      id: 'budget-w',
      userId: 'user-1',
      requestId: 'request-1',
      capMicroUsd: 5n,
      status: 'ACTIVE',
      featureReservationIds: ['feature-reservation'],
    };
    repository.findByRequest.mockResolvedValueOnce(null).mockResolvedValueOnce(winner);
    repository.create.mockRejectedValue(Object.assign(new Error('unique'), { sqlState: '23505' }));

    await expect(
      build().reserve({ userId: 'user-1', requestId: 'request-1', capMicroUsd: 5n }),
    ).resolves.toEqual(winner);
    expect(featureUsage.settle).not.toHaveBeenCalled();
  });

  it('returns the same budget on an idempotent retry with the same cap', async () => {
    reset();
    const existing = {
      id: 'budget-1',
      userId: 'user-1',
      requestId: 'request-1',
      capMicroUsd: 5n,
      status: 'ACTIVE',
    };
    repository.findByRequest.mockResolvedValue(existing);

    await expect(
      build().reserve({ userId: 'user-1', requestId: 'request-1', capMicroUsd: 5n }),
    ).resolves.toEqual(existing);
    expect(allowance.reserve).not.toHaveBeenCalled();
  });

  it('rejects an idempotency retry that tries to change the selected cap', async () => {
    reset();
    repository.findByRequest.mockResolvedValue({
      id: 'budget-1',
      userId: 'user-1',
      requestId: 'request-1',
      capMicroUsd: 5n,
      status: 'ACTIVE',
    });

    await expect(
      build().reserve({ userId: 'user-1', requestId: 'request-1', capMicroUsd: 6n }),
    ).rejects.toThrow('idempotency key already has a different spend cap');
  });

  describe('reserveCall', () => {
    const input = {
      budgetId: 'budget-1',
      requestId: 'job:a',
      creditReservationId: 'hold-2',
      amountMicroUsd: 100n,
    };

    it('returns the repository outcome', async () => {
      reset();
      const result = {
        outcome: ThreadCallReserveOutcome.RESERVED,
        remainingMicroUsd: 900n,
        supersededCreditReservationId: null,
      };
      repository.reserveCall.mockResolvedValue(result);

      await expect(build().reserveCall(input)).resolves.toEqual(result);
      expect(credit.release).not.toHaveBeenCalled();
    });

    it('gives back the credit hold a retry replaced', async () => {
      reset();
      repository.reserveCall.mockResolvedValue({
        outcome: ThreadCallReserveOutcome.RESERVED,
        remainingMicroUsd: 900n,
        supersededCreditReservationId: 'hold-1',
      });

      await build().reserveCall(input);

      expect(credit.release).toHaveBeenCalledWith('hold-1', 'CANCELLED');
    });

    it('does not fail the reservation when the superseded hold cannot be released', async () => {
      reset();
      repository.reserveCall.mockResolvedValue({
        outcome: ThreadCallReserveOutcome.RESERVED,
        remainingMicroUsd: 900n,
        supersededCreditReservationId: 'hold-1',
      });
      credit.release.mockRejectedValue(new Error('redis down'));

      await expect(build().reserveCall(input)).resolves.toMatchObject({
        outcome: ThreadCallReserveOutcome.RESERVED,
      });
    });

    it('turns exhausted retries into a 503 with a retryable code, not a refusal', async () => {
      reset();
      repository.reserveCall.mockRejectedValue(
        new SerializationRetryExhaustedError(8, new Error('P2034')),
      );

      const failure = await build()
        .reserveCall(input)
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(ServiceUnavailableException);
      expect((failure as ServiceUnavailableException).getResponse()).toMatchObject({
        code: 'THREAD_BUDGET_BUSY',
      });
    });

    it('passes any other failure through untouched', async () => {
      reset();
      repository.reserveCall.mockRejectedValue(new Error('connection lost'));
      await expect(build().reserveCall(input)).rejects.toThrow('connection lost');
    });
  });

  describe('summary', () => {
    it('reports the charge counted so far and what is left, in integer micro-USD', async () => {
      reset();
      repository.get.mockResolvedValue({
        status: 'ACTIVE',
        capMicroUsd: 300_000n,
        reservedMicroUsd: 21_226n,
        spentMicroUsd: 12_000n,
      });

      await expect(build().summary('budget-1')).resolves.toEqual({
        status: 'ACTIVE',
        capMicroUsd: 300_000,
        reservedMicroUsd: 21_226,
        spentMicroUsd: 12_000,
        settledMicroUsd: 12_000,
        remainingMicroUsd: 266_774,
        freeAllowanceMicroUsd: 0,
      });
    });

    it('reports what the Free meter charged for the job, for progress', async () => {
      reset();
      repository.get.mockResolvedValue({
        status: 'ACTIVE',
        capMicroUsd: 300_000n,
        reservedMicroUsd: 0n,
        spentMicroUsd: 0n,
      });
      freeMeter.chargedMicroUsd.mockResolvedValue(8_250n);

      await expect(build().summary('budget-1')).resolves.toMatchObject({
        settledMicroUsd: 0,
        freeAllowanceMicroUsd: 8_250,
      });
    });

    it('still answers when the meter cannot be read (0, never an error)', async () => {
      reset();
      repository.get.mockResolvedValue({
        status: 'ACTIVE',
        capMicroUsd: 1n,
        reservedMicroUsd: 0n,
        spentMicroUsd: 0n,
      });
      freeMeter.chargedMicroUsd.mockRejectedValue(new Error('db down'));

      await expect(build().summary('budget-1')).resolves.toMatchObject({
        freeAllowanceMicroUsd: 0,
      });
    });

    it('answers 404 for a budget that does not exist', async () => {
      reset();
      repository.get.mockResolvedValue(null);
      await expect(build().summary('nope')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('close', () => {
    it('consumes the plan reservations when the job finished', async () => {
      reset();
      repository.get.mockResolvedValue({ status: 'ACTIVE', featureReservationIds: ['feature-a'] });
      repository.close.mockResolvedValue({ closed: true, releasedCreditReservationIds: [] });

      await expect(build().close('budget-1', ThreadJobBudgetCloseStatus.FINALIZED)).resolves.toBe(
        true,
      );
      expect(featureUsage.settle).toHaveBeenCalledWith('feature-a', 'CONSUME');
    });

    it('releases in-flight calls, gives back their credit holds and returns the allowance (D5)', async () => {
      reset();
      repository.get.mockResolvedValue({ status: 'ACTIVE', featureReservationIds: ['feature-a'] });
      repository.close.mockResolvedValue({
        closed: true,
        releasedCreditReservationIds: ['hold-1', 'hold-2'],
      });

      await expect(build().close('budget-1', ThreadJobBudgetCloseStatus.RELEASED)).resolves.toBe(
        true,
      );
      expect(credit.release.mock.calls).toEqual([
        ['hold-1', 'CANCELLED'],
        ['hold-2', 'CANCELLED'],
      ]);
      expect(featureUsage.settle).toHaveBeenCalledWith('feature-a', 'RELEASE');
    });

    it('closes even when a credit hold cannot be given back (the sweeper reclaims it)', async () => {
      reset();
      repository.get.mockResolvedValue({ status: 'ACTIVE', featureReservationIds: ['feature-a'] });
      repository.close.mockResolvedValue({
        closed: true,
        releasedCreditReservationIds: ['hold-1'],
      });
      credit.release.mockRejectedValue(new Error('redis down'));

      await expect(build().close('budget-1', ThreadJobBudgetCloseStatus.RELEASED)).resolves.toBe(
        true,
      );
      expect(featureUsage.settle).toHaveBeenCalledWith('feature-a', 'RELEASE');
    });

    it('asks the caller to retry when the allowance cannot be settled, and finishes on the retry', async () => {
      reset();
      repository.get.mockResolvedValueOnce({
        status: 'ACTIVE',
        featureReservationIds: ['feature-a', 'feature-b'],
      });
      repository.close.mockResolvedValue({ closed: true, releasedCreditReservationIds: [] });
      featureUsage.settle.mockRejectedValueOnce(new Error('policy store down'));

      await expect(
        build().close('budget-1', ThreadJobBudgetCloseStatus.RELEASED),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(featureUsage.settle).toHaveBeenCalledTimes(2);

      featureUsage.settle.mockClear();
      repository.get.mockResolvedValue({
        status: 'RELEASED',
        featureReservationIds: ['feature-a', 'feature-b'],
      });
      await expect(build().close('budget-1', ThreadJobBudgetCloseStatus.RELEASED)).resolves.toBe(
        true,
      );
      expect(featureUsage.settle).toHaveBeenCalledTimes(2);
      expect(repository.close).toHaveBeenCalledTimes(1);
    });

    it('answers false for a budget closed the OTHER way and does not touch the allowance', async () => {
      reset();
      repository.get.mockResolvedValue({
        status: 'FINALIZED',
        featureReservationIds: ['feature-a'],
      });

      await expect(build().close('budget-1', ThreadJobBudgetCloseStatus.RELEASED)).resolves.toBe(
        false,
      );
      expect(featureUsage.settle).not.toHaveBeenCalled();
    });

    it('answers false for an unknown budget', async () => {
      reset();
      repository.get.mockResolvedValue(null);
      await expect(build().close('nope', ThreadJobBudgetCloseStatus.RELEASED)).resolves.toBe(false);
    });

    it('settles the allowance once when two closes race and one loses', async () => {
      reset();
      repository.get
        .mockResolvedValueOnce({ status: 'ACTIVE', featureReservationIds: ['feature-a'] })
        .mockResolvedValueOnce({ status: 'ACTIVE', featureReservationIds: ['feature-a'] })
        .mockResolvedValue({ status: 'RELEASED', featureReservationIds: ['feature-a'] });
      repository.close
        .mockResolvedValueOnce({ closed: true, releasedCreditReservationIds: ['hold-1'] })
        .mockResolvedValueOnce({ closed: false, releasedCreditReservationIds: [] });
      const service = build();

      const [first, second] = await Promise.all([
        service.close('budget-1', ThreadJobBudgetCloseStatus.RELEASED),
        service.close('budget-1', ThreadJobBudgetCloseStatus.RELEASED),
      ]);

      expect(first).toBe(true);
      expect(second).toBe(true);
      expect(credit.release).toHaveBeenCalledTimes(1);
    });
    describe('PLATFORM_FAILED', () => {
      const failed = ThreadJobBudgetCloseStatus.PLATFORM_FAILED;

      it('refunds the Free meter and returns the lifetime allowance hold', async () => {
        reset();
        repository.get.mockResolvedValue({
          status: 'ACTIVE',
          featureReservationIds: ['feature-a'],
        });
        repository.close.mockResolvedValue({
          closed: true,
          releasedCreditReservationIds: ['hold-1'],
        });
        freeMeter.refundFinishedCalls.mockResolvedValue(5_000n);

        await expect(build().close('budget-1', failed)).resolves.toBe(true);
        expect(repository.close).toHaveBeenCalledWith('budget-1', 'PLATFORM_FAILED');
        expect(credit.release).toHaveBeenCalledWith('hold-1', 'CANCELLED');
        expect(freeMeter.refundFinishedCalls).toHaveBeenCalledWith('budget-1');
        expect(featureUsage.settle).toHaveBeenCalledWith('feature-a', 'RELEASE');
      });

      it('stops refunding once the user has used the daily refund cap and consumes the attempt', async () => {
        reset();
        repository.get.mockResolvedValue({
          id: 'budget-1',
          userId: 'user-1',
          status: 'ACTIVE',
          featureReservationIds: ['feature-a'],
        });
        repository.close.mockResolvedValue({ closed: true, releasedCreditReservationIds: [] });
        freeMeter.countRefundsSince.mockResolvedValue(THREAD_FREE_REFUNDS_PER_DAY);

        await expect(build().close('budget-1', failed)).resolves.toBe(true);

        expect(repository.close).toHaveBeenCalledWith('budget-1', 'FINALIZED');
        expect(freeMeter.refundFinishedCalls).not.toHaveBeenCalled();
        expect(featureUsage.settle).toHaveBeenCalledWith('feature-a', 'CONSUME');
      });

      it('reads the cap from the setting at close time: a lowered cap stops refunds sooner', async () => {
        reset();
        repository.get.mockResolvedValue({
          id: 'budget-1',
          userId: 'user-1',
          status: 'ACTIVE',
          featureReservationIds: [],
        });
        repository.close.mockResolvedValue({ closed: true, releasedCreditReservationIds: [] });
        freeMeter.countRefundsSince.mockResolvedValue(2);
        const settings = createSettingsReader(async () => [
          storedRow('auth.threadFreeRefundsPerDay', '2'),
        ]);
        await settings.refresh();

        await build(settings).close('budget-1', failed);

        expect(repository.close).toHaveBeenCalledWith('budget-1', 'FINALIZED');
        expect(freeMeter.refundFinishedCalls).not.toHaveBeenCalled();
      });

      it('a raised cap keeps refunding past the old constant of 5', async () => {
        reset();
        repository.get.mockResolvedValue({
          id: 'budget-1',
          userId: 'user-1',
          status: 'ACTIVE',
          featureReservationIds: [],
        });
        repository.close.mockResolvedValue({ closed: true, releasedCreditReservationIds: [] });
        freeMeter.countRefundsSince.mockResolvedValue(5);
        const settings = createSettingsReader(async () => [
          storedRow('auth.threadFreeRefundsPerDay', '8'),
        ]);
        await settings.refresh();

        await build(settings).close('budget-1', failed);

        expect(repository.close).toHaveBeenCalledWith('budget-1', 'PLATFORM_FAILED');
      });

      it('a cap of 0 refunds nothing', async () => {
        reset();
        repository.get.mockResolvedValue({
          id: 'budget-1',
          userId: 'user-1',
          status: 'ACTIVE',
          featureReservationIds: [],
        });
        repository.close.mockResolvedValue({ closed: true, releasedCreditReservationIds: [] });
        freeMeter.countRefundsSince.mockResolvedValue(0);
        const settings = createSettingsReader(async () => [
          storedRow('auth.threadFreeRefundsPerDay', '0'),
        ]);
        await settings.refresh();

        await build(settings).close('budget-1', failed);

        expect(repository.close).toHaveBeenCalledWith('budget-1', 'FINALIZED');
      });

      it('before the registry ever loads the cap is the default 5, the conservative number', async () => {
        reset();
        repository.get.mockResolvedValue({
          id: 'budget-1',
          userId: 'user-1',
          status: 'ACTIVE',
          featureReservationIds: [],
        });
        repository.close.mockResolvedValue({ closed: true, releasedCreditReservationIds: [] });
        freeMeter.countRefundsSince.mockResolvedValue(5);
        const settings = createSettingsReader(async () => {
          throw new Error('database down');
        });

        await build(settings).close('budget-1', failed);

        expect(repository.close).toHaveBeenCalledWith('budget-1', 'FINALIZED');
      });

      it('still refunds below the cap', async () => {
        reset();
        repository.get.mockResolvedValue({
          id: 'budget-1',
          userId: 'user-1',
          status: 'ACTIVE',
          featureReservationIds: [],
        });
        repository.close.mockResolvedValue({ closed: true, releasedCreditReservationIds: [] });
        freeMeter.countRefundsSince.mockResolvedValue(THREAD_FREE_REFUNDS_PER_DAY - 1);

        await build().close('budget-1', failed);

        expect(repository.close).toHaveBeenCalledWith('budget-1', 'PLATFORM_FAILED');
        expect(freeMeter.refundFinishedCalls).toHaveBeenCalledWith('budget-1');
      });

      it('treats a retried close of a capped refund as done', async () => {
        reset();
        repository.get.mockResolvedValue({
          id: 'budget-1',
          userId: 'user-1',
          status: 'FINALIZED',
          featureReservationIds: [],
        });

        await expect(build().close('budget-1', failed)).resolves.toBe(true);
        expect(freeMeter.refundFinishedCalls).not.toHaveBeenCalled();
      });

      it('never refunds for FINALIZED or RELEASED closes', async () => {
        for (const status of [
          ThreadJobBudgetCloseStatus.FINALIZED,
          ThreadJobBudgetCloseStatus.RELEASED,
        ]) {
          reset();
          repository.get.mockResolvedValue({ status: 'ACTIVE', featureReservationIds: [] });
          repository.close.mockResolvedValue({ closed: true, releasedCreditReservationIds: [] });
          await build().close('budget-1', status);
          expect(freeMeter.refundFinishedCalls).not.toHaveBeenCalled();
        }
      });

      it('still returns the allowance hold when the refund fails, and asks for a retry', async () => {
        reset();
        repository.get.mockResolvedValue({
          status: 'ACTIVE',
          featureReservationIds: ['feature-a'],
        });
        repository.close.mockResolvedValue({ closed: true, releasedCreditReservationIds: [] });
        freeMeter.refundFinishedCalls.mockRejectedValueOnce(new Error('db down'));

        await expect(build().close('budget-1', failed)).rejects.toBeInstanceOf(
          ServiceUnavailableException,
        );
        expect(featureUsage.settle).toHaveBeenCalledWith('feature-a', 'RELEASE');

        // The retry finds the budget closed the same way and finishes the refund.
        repository.get.mockResolvedValue({
          status: 'PLATFORM_FAILED',
          featureReservationIds: ['feature-a'],
        });
        freeMeter.refundFinishedCalls.mockResolvedValue(5_000n);
        await expect(build().close('budget-1', failed)).resolves.toBe(true);
        expect(freeMeter.refundFinishedCalls).toHaveBeenCalledTimes(2);
        expect(repository.close).toHaveBeenCalledTimes(1);
      });

      it('answers false for a budget already closed another way, with no refund', async () => {
        reset();
        repository.get.mockResolvedValue({ status: 'RELEASED', featureReservationIds: ['a'] });

        await expect(build().close('budget-1', failed)).resolves.toBe(false);
        expect(freeMeter.refundFinishedCalls).not.toHaveBeenCalled();
        expect(featureUsage.settle).not.toHaveBeenCalled();
      });

      it('refunds once when two closes race and one loses', async () => {
        reset();
        repository.get
          .mockResolvedValueOnce({ status: 'ACTIVE', featureReservationIds: ['feature-a'] })
          .mockResolvedValueOnce({ status: 'ACTIVE', featureReservationIds: ['feature-a'] })
          .mockResolvedValue({ status: 'PLATFORM_FAILED', featureReservationIds: ['feature-a'] });
        repository.close
          .mockResolvedValueOnce({ closed: true, releasedCreditReservationIds: [] })
          .mockResolvedValueOnce({ closed: false, releasedCreditReservationIds: [] });
        const service = build();

        const results = await Promise.all([service.close('b', failed), service.close('b', failed)]);

        expect(results).toEqual([true, true]);
        expect(freeMeter.refundFinishedCalls).toHaveBeenCalledTimes(1);
        expect(featureUsage.settle).toHaveBeenCalledTimes(1);
      });
    });
  });
});
