// ADR-311: the job takes its money cap from the allowance decision, and a bought budget travels to auth-service,
// is believed only as the exact amount the person agreed to, and a refusal for its range reaches the person.
import {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  type DeepResearchAdmissionResult,
  DeepResearchJobSize,
} from '@claw/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';

import { BusinessException } from '../../../common/errors/business.exception';
import { makeAdmission, startRequest } from './deep-admission-harness';

type Setup = ReturnType<typeof makeAdmission>;

const TERMS = {
  minMicroUsd: 1_000_000,
  maxMicroUsd: 20_000_000,
  defaultMicroUsd: 2_000_000,
  marginBps: 1060,
};

const answer = (
  outcome: DeepResearchAdmissionOutcome,
  extra: Partial<DeepResearchAdmissionResult> = {},
): DeepResearchAdmissionResult => ({
  outcome,
  reason: null,
  size: DeepResearchJobSize.STANDARD,
  priceMicroUsd: 0,
  limit: 5,
  used: 5,
  remaining: 0,
  creditAvailableMicroUsd: 50_000_000,
  ...extra,
});

const failure = async (work: Promise<unknown>): Promise<BusinessException> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof BusinessException) return error;
    throw error;
  }
  throw new Error('expected the start to be refused');
};

describe('the money cap of a job comes from the allowance decision', () => {
  let t: Setup;

  beforeEach(() => {
    t = makeAdmission();
  });

  it('stores the plan cap auth-service returned on the job', async () => {
    t.allowance.admit.mockResolvedValue(
      answer(DeepResearchAdmissionOutcome.INCLUDED, { maxCostMicroUsd: 2_000_000 }),
    );

    await t.service.start(startRequest());

    expect(t.store.visible()[0]?.maxCostMicroUsd).toBe(2_000_000n);
  });

  it('lets the allowance cap win over the plan bounds row (an admin edits it in one place)', async () => {
    t.state.plans = [
      { planSlug: 'pro', maxQueries: 50, maxPages: 50, maxMinutes: 30, maxCostMicroUsd: 9_000_000 },
    ] as never;
    t.allowance.admit.mockResolvedValue(
      answer(DeepResearchAdmissionOutcome.INCLUDED, { maxCostMicroUsd: 2_000_000 }),
    );

    await t.service.start(startRequest());

    expect(t.store.visible()[0]?.maxCostMicroUsd).toBe(2_000_000n);
  });

  it('falls back to the plan bounds row when the allowance sets no cap', async () => {
    t.state.plans = [
      { planSlug: 'pro', maxQueries: 50, maxPages: 50, maxMinutes: 30, maxCostMicroUsd: 9_000_000 },
    ] as never;
    t.allowance.admit.mockResolvedValue(
      answer(DeepResearchAdmissionOutcome.INCLUDED, { maxCostMicroUsd: null }),
    );

    await t.service.start(startRequest());

    expect(t.store.visible()[0]?.maxCostMicroUsd).toBe(9_000_000n);
  });

  it('falls back to the plan bounds row for an older auth-service that sends no cap field', async () => {
    t.state.plans = [
      { planSlug: 'pro', maxQueries: 50, maxPages: 50, maxMinutes: 30, maxCostMicroUsd: 9_000_000 },
    ] as never;

    await t.service.start(startRequest());

    expect(t.store.visible()[0]?.maxCostMicroUsd).toBe(9_000_000n);
  });

  it('leaves an administrator uncapped', async () => {
    t.state.facts = { ...t.state.facts, isAdmin: true };
    t.allowance.admit.mockResolvedValue(
      answer(DeepResearchAdmissionOutcome.EXEMPT, { maxCostMicroUsd: null }),
    );

    await t.service.start(startRequest());

    expect(t.store.visible()[0]?.maxCostMicroUsd).toBeNull();
  });
});

describe('buying a job with a budget', () => {
  let t: Setup;

  beforeEach(() => {
    t = makeAdmission();
  });

  const paid = (price: number): DeepResearchAdmissionResult =>
    answer(DeepResearchAdmissionOutcome.PAID, {
      priceMicroUsd: price,
      budgetMicroUsd: price,
      maxCostMicroUsd: Math.floor((price * 10_000) / 11_060),
      budget: TERMS,
    });

  it('sends the budget to auth-service and caps the job at the budget less the margin', async () => {
    t.allowance.admit.mockResolvedValue(paid(5_000_000));

    const view = await t.service.start(
      startRequest({
        budgetMicroUsd: 5_000_000,
        confirmedPaid: true,
        confirmedPriceMicroUsd: 5_000_000,
      }),
    );

    expect(t.allowance.admit.mock.calls[0]?.[0]).toMatchObject({
      confirmedPaid: true,
      budgetMicroUsd: 5_000_000,
    });
    expect(view).toMatchObject({ billing: 'PAID', priceMicroUsd: 5_000_000 });
    expect(t.store.visible()[0]?.maxCostMicroUsd).toBe(4_520_795n);
  });

  it('does not believe the agreement when it names another amount, or none', async () => {
    t.allowance.admit.mockResolvedValue(
      answer(DeepResearchAdmissionOutcome.NEEDS_CONSENT, {
        priceMicroUsd: 5_000_000,
        budget: TERMS,
      }),
    );

    for (const price of [null, 1_000_000, 5_000_001]) {
      const error = await failure(
        t.service.start(
          startRequest({
            budgetMicroUsd: 5_000_000,
            confirmedPaid: true,
            confirmedPriceMicroUsd: price,
          }),
        ),
      );
      expect(error.code).toBe('DEEP_RESEARCH_CONSENT_REQUIRED');
    }
    expect(t.allowance.admit.mock.calls.every(([call]) => call.confirmedPaid === false)).toBe(true);
    expect(t.store.all()).toHaveLength(0);
  });

  it('gives the picker its range with the consent answer', async () => {
    t.allowance.admit.mockResolvedValue(
      answer(DeepResearchAdmissionOutcome.NEEDS_CONSENT, {
        priceMicroUsd: 1_000_000,
        budget: TERMS,
      }),
    );

    const error = await failure(t.service.start(startRequest()));

    expect(error.getStatus()).toBe(409);
    expect(error.details).toMatchObject({ budget: TERMS });
  });

  it('refuses a budget outside the range with a 400 and leaves no job', async () => {
    t.allowance.admit.mockResolvedValue(
      answer(DeepResearchAdmissionOutcome.REFUSED, {
        reason: DeepResearchAdmissionReason.BUDGET_OUT_OF_RANGE,
        budget: TERMS,
      }),
    );

    const error = await failure(
      t.service.start(
        startRequest({
          budgetMicroUsd: 90_000_000,
          confirmedPaid: true,
          confirmedPriceMicroUsd: 90_000_000,
        }),
      ),
    );

    expect(error.getStatus()).toBe(400);
    expect(error.code).toBe('DEEP_RESEARCH_BUDGET_OUT_OF_RANGE');
    expect(t.store.all()).toHaveLength(0);
  });

  it('refuses with the existing no-credit answer (402) and the range when credit is 0', async () => {
    t.allowance.admit.mockResolvedValue(
      answer(DeepResearchAdmissionOutcome.REFUSED, {
        reason: DeepResearchAdmissionReason.NO_CREDIT_OR_LIMIT,
        creditAvailableMicroUsd: 0,
        budget: TERMS,
      }),
    );

    const error = await failure(
      t.service.start(
        startRequest({
          budgetMicroUsd: 1_000_000,
          confirmedPaid: true,
          confirmedPriceMicroUsd: 1_000_000,
        }),
      ),
    );

    expect(error.getStatus()).toBe(402);
    expect(error.code).toBe('DEEP_RESEARCH_NO_CREDIT_OR_LIMIT');
    expect(error.details).toMatchObject({ creditAvailableMicroUsd: 0 });
  });

  it('gives back the hold of a purchase whose answer does not match what the person agreed to', async () => {
    t.allowance.admit.mockResolvedValue(paid(5_000_000));

    const error = await failure(
      t.service.start(
        startRequest({
          budgetMicroUsd: 5_000_000,
          confirmedPaid: true,
          confirmedPriceMicroUsd: 4_000_000,
        }),
      ),
    );

    expect(error.code).toBe('DEEP_RESEARCH_CONSENT_REQUIRED');
    expect(t.allowance.settleCalls).toHaveLength(1);
    expect(t.allowance.settleCalls[0]?.settlement).toBe('RELEASE');
  });
});
