// The catalogue's `deepResearch` block puts these numbers on the seven system plans, and a plan with
// no block must be OFF.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const planCatalog = require('../plan-catalog.seeder.cjs');

type Definition = {
  slug: string;
  deepResearch: { perMonth: number | null; size: string; maxCostMicroUsdPerJob?: number };
};

const catalog: Definition[] = planCatalog.PLAN_CATALOG;
const contract = (): string =>
  readFileSync(join(__dirname, '..', '..', 'contract.prisma'), 'utf8').replaceAll(/ +/gu, ' ');

// Today's ladder (Free was cut from 5 to 2 jobs at the public launch).
const LADDER: [string, number | null, string][] = [
  ['free', 2, 'STANDARD'],
  ['starter', 10, 'STANDARD'],
  ['plus', 15, 'STANDARD'],
  ['pro', 20, 'STANDARD'],
  ['team', 25, 'LARGE'],
  ['scale', 30, 'LARGE'],
  ['unlimited', null, 'LARGE'],
];

// The owner's per-job money cap (2026-12-18), micro-USD, and Unlimited's 50 jobs a month.
const CAPS: Record<string, number> = {
  free: 1_000_000,
  starter: 1_000_000,
  plus: 1_500_000,
  pro: 2_000_000,
  team: 3_000_000,
  scale: 5_000_000,
  unlimited: 10_000_000,
};
const SEEDED_JOBS: Record<string, number> = { unlimited: 50 };

describe('the Deep research allowance on rollout', () => {
  it.each(LADDER)('seeds %s with %s jobs a month and size %s', (slug, jobs, size) => {
    const plan = catalog.find((entry) => entry.slug === slug) as Definition;
    const seeded = SEEDED_JOBS[slug] ?? jobs;

    expect(plan.deepResearch).toEqual({
      perMonth: seeded,
      size,
      maxCostMicroUsdPerJob: CAPS[slug],
    });
    expect(planCatalog.deepResearchProjection(plan.deepResearch)).toEqual({
      deepResearchJobsPerMonth: seeded,
      deepResearchJobSize: size,
      deepResearchMaxCostMicroUsdPerJob: CAPS[slug],
    });
  });

  it('covers exactly the seven system plans, no more', () => {
    expect(catalog.map((plan) => plan.slug).sort()).toEqual(LADDER.map(([slug]) => slug).sort());
  });

  it('gives every other plan 0 jobs and STANDARD, and never null, when it has no block', () => {
    const off = {
      deepResearchJobsPerMonth: 0,
      deepResearchJobSize: 'STANDARD',
      deepResearchMaxCostMicroUsdPerJob: null,
    };

    expect(planCatalog.deepResearchProjection(undefined)).toEqual(off);
    expect(planCatalog.deepResearchProjection({})).toEqual(off);
    expect(planCatalog.deepResearchProjection({ size: 'HUGE' })).toEqual(off);
    expect(contract()).toContain('deepResearchJobsPerMonth Int? @default(0)');
    expect(contract()).toContain(
      'deepResearchJobSize pg.enum(DeepResearchJobSize) @default("STANDARD")',
    );
  });

  it('has the feature key', () => {
    expect(contract()).toContain('DEEP_RESEARCH = "DEEP_RESEARCH"');
  });

  it('keeps the numbers out of the checksummed payload, so no boot warns', () => {
    expect(JSON.stringify(planCatalog.payload)).not.toContain('deepResearch');
  });
});
