// The quote and the options of a job on the research side: what travels to auth-service, what is kept, and what a user
// is never sent. The newer price rule is switched on here by naming it; every number is made up.
import {
  DeepResearchAdmissionOutcome,
  DeepResearchJobSize,
  DeepResearchPriceLineKey as Key,
} from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { startDeepJobSchema } from '../dto/deep-job.dto';
import { admissionResultSchema, quoteAnswerSchema } from '../schemas/deep-allowance.schema';
import { pageStartRequestOf } from '../utilities/deep-job-start-request.utility';
import { makeAdmission, startRequest } from './deep-admission-harness';

vi.mock('../constants/deep-price-policy.constants', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  DEEP_IMPLEMENTED_PRICE_POLICIES: [1, 2],
}));

const BUDGET = 5_000_000;
const VIDEO = { key: Key.AUDIOVISUAL_VIDEO, priceMicroUsd: 1_000_000, plannedUnits: 10 };
const CAPS = [{ key: Key.AUDIOVISUAL_VIDEO, maxCostMicroUsd: 750_000 }];
const admitted = {
  outcome: DeepResearchAdmissionOutcome.PAID,
  reason: null,
  size: DeepResearchJobSize.STANDARD,
  priceMicroUsd: BUDGET,
  limit: null,
  used: 0,
  remaining: null,
  creditAvailableMicroUsd: 1,
  maxCostMicroUsd: 3_750_000,
  pricePolicyVersion: 2,
  optionCaps: CAPS,
};
const bought = {
  budgetMicroUsd: BUDGET,
  confirmedPaid: true,
  confirmedPriceMicroUsd: BUDGET,
  options: [VIDEO],
};

describe('options of a Deep research start', () => {
  let t: ReturnType<typeof makeAdmission>;

  beforeEach(() => {
    t = makeAdmission();
    t.allowance.admit = vi.fn().mockResolvedValue(admitted) as never;
  });

  it('sends the options with the budget and keeps their caps on the job', async () => {
    const activate = vi.spyOn(t.store, 'activate');

    const view = await t.service.start(startRequest(bought));

    expect(vi.mocked(t.allowance.admit).mock.calls[0]?.[0]).toMatchObject({
      budgetMicroUsd: BUDGET,
      options: [VIDEO],
    });
    // The units the person was shown stay with the cap: they say how much the option may promise.
    expect(activate.mock.calls[0]?.[0]).toMatchObject({
      optionCaps: [{ ...CAPS[0], plannedUnits: VIDEO.plannedUnits }],
    });
    expect(JSON.stringify(view)).not.toContain('maxCostMicroUsd');
  });

  it('keeps part of the budget for the report under the newer price rule only', async () => {
    const activate = vi.spyOn(t.store, 'activate');
    await t.service.start(startRequest(bought));
    const kept = activate.mock.calls[0]?.[0].finalizationReserveMicroUsd ?? 0;
    const own = 3_750_000 - CAPS.reduce((sum, cap) => sum + cap.maxCostMicroUsd, 0);
    expect(kept).toBe(Math.floor((own * 40) / 100));

    const older = makeAdmission();
    older.allowance.admit = vi
      .fn()
      .mockResolvedValue({ ...admitted, pricePolicyVersion: undefined }) as never;
    const activateOlder = vi.spyOn(older.store, 'activate');
    await older.service.start(startRequest(bought));
    expect(activateOlder.mock.calls[0]?.[0]).not.toHaveProperty('finalizationReserveMicroUsd');
  });

  it('never sends options without a budget', async () => {
    await t.service.start(startRequest({ options: [VIDEO] })).catch(() => null);

    expect(vi.mocked(t.allowance.admit).mock.calls[0]?.[0]).not.toHaveProperty('options');
  });

  it('takes options from the page and refuses the job line and an unknown one', () => {
    const body = { topic: 'solar panel recycling', budgetMicroUsd: BUDGET, options: [VIDEO] };
    const parsed = startDeepJobSchema.parse(body);

    expect(pageStartRequestOf('u1', parsed).options).toEqual([VIDEO]);
    for (const key of [Key.BASE, 'SOMETHING_ELSE']) {
      const bad = { ...body, options: [{ ...VIDEO, key }] };
      expect(startDeepJobSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('reads the caps of an admit answer', () => {
    expect(admissionResultSchema.parse(admitted).optionCaps).toEqual(CAPS);
  });
});

describe('the quote a user is shown', () => {
  const quote = {
    policyVersion: 2,
    options: [VIDEO],
    limit: { minMicroUsd: 1, maxMicroUsd: 2, suggestedMicroUsd: 1 },
    creditAvailableMicroUsd: 2,
  };
  let t: ReturnType<typeof makeAdmission>;
  const ask = vi.fn();

  beforeEach(() => {
    t = makeAdmission();
    ask.mockReset().mockResolvedValue({ quote, reason: null });
    Object.assign(t.allowance, { quote: ask });
  });

  it('passes on what auth-service offers, naming the rule this image runs', async () => {
    await expect(t.service.quote('user-1')).resolves.toEqual({ quote, reason: null });
    expect(ask).toHaveBeenCalledWith({ userId: 'user-1', pricePolicyVersion: 2 });
  });

  it('offers nothing when auth-service does not answer', async () => {
    ask.mockRejectedValue(new Error('down'));

    await expect(t.service.quote('user-1')).resolves.toEqual({ quote: null, reason: null });
  });

  it('asks nothing for a user without access', async () => {
    t.state.settings = { ...t.state.settings, enabled: false };

    await expect(t.service.quote('user-1')).resolves.toEqual({ quote: null, reason: null });
    expect(ask).not.toHaveBeenCalled();
  });

  it('drops anything internal auth-service might add', () => {
    const parsed = quoteAnswerSchema.parse({
      quote: { ...quote, grossMarginBps: 2500 },
      reason: null,
    });

    expect(parsed.quote).toEqual(quote);
  });
});
