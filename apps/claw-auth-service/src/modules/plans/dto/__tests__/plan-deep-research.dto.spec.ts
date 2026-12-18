import { createPlanSchema } from '../create-plan.dto';
import { updatePlanSchema } from '../update-plan.dto';

const create = { name: 'Xy', slug: 'xy', dailyTokenQuota: 1 };

describe.each([
  ['create', (extra: object) => createPlanSchema.safeParse({ ...create, ...extra })],
  ['update', (extra: object) => updatePlanSchema.safeParse(extra)],
])('%s plan DTO: Deep research allowance', (_name, parse) => {
  it.each([null, 0, 5, 100_000])('takes %s jobs a month and keeps it', (value) => {
    expect(parse({ deepResearchJobsPerMonth: value }).data).toMatchObject({
      deepResearchJobsPerMonth: value,
    });
  });

  it.each([-1, 1.5, 100_001, '5'])('refuses %s jobs a month', (value) => {
    expect(parse({ deepResearchJobsPerMonth: value }).success).toBe(false);
  });

  it.each(['STANDARD', 'LARGE'])('takes the job size %s', (value) => {
    expect(parse({ deepResearchJobSize: value }).data).toMatchObject({
      deepResearchJobSize: value,
    });
  });

  it.each(['HUGE', 'standard', null, 3])('refuses the job size %j', (value) => {
    expect(parse({ deepResearchJobSize: value }).success).toBe(false);
  });

  it.each([null, 100_000, 1_000_000, 50_000_000])(
    'takes the per-plan price %s (null = the global price)',
    (value) => {
      expect(parse({ deepResearchOveragePriceMicroUsd: value }).data).toMatchObject({
        deepResearchOveragePriceMicroUsd: value,
      });
    },
  );

  it.each([0, 99_999, 50_000_001, 1.5, -5, '1000000'])('refuses the per-plan price %j', (value) => {
    expect(parse({ deepResearchOveragePriceMicroUsd: value }).success).toBe(false);
  });

  it.each([null, 100_000, 2_000_000, 50_000_000])('takes the per-job money cap %s', (value) => {
    expect(parse({ deepResearchMaxCostMicroUsdPerJob: value }).data).toMatchObject({
      deepResearchMaxCostMicroUsdPerJob: value,
    });
  });

  it.each([0, 99_999, 50_000_001, -1, 1.5, '2000000'])(
    'refuses the per-job money cap %j',
    (value) => {
      expect(parse({ deepResearchMaxCostMicroUsdPerJob: value }).success).toBe(false);
    },
  );

  it('leaves both out when none is sent (the database default, 0 and STANDARD, applies)', () => {
    const parsed = parse({});

    expect(parsed.data).not.toHaveProperty('deepResearchJobsPerMonth');
    expect(parsed.data).not.toHaveProperty('deepResearchJobSize');
    expect(parsed.data).not.toHaveProperty('deepResearchOveragePriceMicroUsd');
    expect(parsed.data).not.toHaveProperty('deepResearchMaxCostMicroUsdPerJob');
  });
});
