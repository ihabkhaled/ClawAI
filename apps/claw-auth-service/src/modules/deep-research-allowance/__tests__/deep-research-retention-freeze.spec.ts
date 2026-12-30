// How long a report is kept is decided when the job starts and copied onto the admission: a later change of the plan or
// of a setting moves nothing that was already bought. Real allowance service, in memory, made-up numbers.
import {
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchPricePolicyVersion as Policy,
} from '@claw/shared-types';

import {
  ask,
  buildHarness,
  DOLLAR,
  type Harness,
  NOW,
  WALLET_SETTINGS,
} from './deep-research-allowance.fixture';

const start = (requestId = 'job') => ({
  ...ask(requestId),
  confirmedPaid: true,
  pricePolicyVersion: Policy.ACCEPTED_LIMIT,
  budgetMicroUsd: 5_000_000,
});

const onPlan = (slug: string, days: number | null = null, settings = {}): Harness => {
  const h = buildHarness({
    creditMicroUsd: 20n * DOLLAR,
    implemented: [Policy.INCLUDED_OR_BOUGHT, Policy.ACCEPTED_LIMIT],
    settings: { ...WALLET_SETTINGS, ...settings },
  });
  h.plans.findEffectiveForUser.mockResolvedValue({
    id: 'plan-1',
    slug,
    isDefault: false,
    isTrial: false,
    deepResearchJobsPerMonth: 5,
    deepResearchJobSize: 'STANDARD',
    deepResearchOveragePriceMicroUsd: null,
    deepResearchStartAllowed: true,
    deepResearchRetentionDays: days,
  });
  return h;
};

describe('the days a Deep research report is kept, frozen at the start', () => {
  it.each([
    ['starter', 10],
    ['plus', 15],
    ['pro', 20],
    ['team', 30],
    ['scale', 40],
    ['unlimited', 0],
  ])('takes the setting of the %s plan: %i days', async (slug, days) => {
    const h = onPlan(slug);

    const answer = await h.service.admit(start(), NOW);

    expect(answer).toMatchObject({ outcome: Outcome.PAID, reportRetentionDays: days });
    expect(h.rows[0]).toMatchObject({ reportRetentionDays: days });
  });

  it.each([0, 365])('lets the number set on the plan win: %i', async (days) => {
    const answer = await onPlan('pro', days).service.admit(start(), NOW);

    expect(answer.reportRetentionDays).toBe(days);
  });

  it('says nothing for a plan with no number, so the platform number applies', async () => {
    const answer = await onPlan('custom-plan').service.admit(start(), NOW);

    expect(answer.outcome).toBe(Outcome.PAID);
    expect(answer).not.toHaveProperty('reportRetentionDays');
  });

  it('keeps the frozen number for a replay after an admin changes the setting', async () => {
    const h = onPlan('starter');
    await h.service.admit(start(), NOW);

    h.setSetting('auth.deepResearchRetentionDaysStarter', 3);

    expect((await h.service.admit(start(), NOW)).reportRetentionDays).toBe(10);
    expect((await h.service.admit(start('next'), NOW)).reportRetentionDays).toBe(3);
  });

  it('is shown before payment, in the quote', async () => {
    const h = onPlan('plus');

    const answer = await h.service.quote(
      { userId: 'u1', pricePolicyVersion: Policy.ACCEPTED_LIMIT },
      NOW,
    );

    expect(answer.quote).toMatchObject({ retentionDays: 15 });
  });
});
