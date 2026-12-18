// A fresh install (the catalogue's `deepResearch` block) and an existing one (the migration's SQL)
// must put the same numbers on the seven system plans, and a plan with no block must be OFF.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const planCatalog = require('../plan-catalog.seeder.cjs');

type Definition = {
  slug: string;
  deepResearch: { perMonth: number | null; size: string; maxCostMicroUsdPerJob?: number };
};

const catalog: Definition[] = planCatalog.PLAN_CATALOG;
const MIGRATIONS = join(__dirname, '..', '..', 'migrations');
const ALLOWANCE = readFileSync(
  join(MIGRATIONS, '20261217110100_plan_deep_research_allowance', 'migration.sql'),
  'utf8',
);
const MONEY_CAP = readFileSync(
  join(MIGRATIONS, '20261218100000_deep_research_job_money_cap_and_budget', 'migration.sql'),
  'utf8',
);
const FEATURE_KEY = readFileSync(
  join(MIGRATIONS, '20261217110000_add_deep_research_feature_key', 'migration.sql'),
  'utf8',
);

// The catalogue is today's ladder (Free was cut from 5 to 2 jobs at the public launch). The rollout
// migration is history and keeps the numbers it first seeded; production was changed through the audited admin API.
const LADDER: [string, number | null, string][] = [
  ['free', 2, 'STANDARD'],
  ['starter', 10, 'STANDARD'],
  ['plus', 15, 'STANDARD'],
  ['pro', 20, 'STANDARD'],
  ['team', 25, 'LARGE'],
  ['scale', 30, 'LARGE'],
  ['unlimited', null, 'LARGE'],
];

// The owner's per-job money cap (2026-12-18), micro-USD, and Unlimited's 50 jobs a month (set by the money-cap migration).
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

  it.each(LADDER)('moves %s to the same money cap in the money-cap migration', (slug) => {
    expect(MONEY_CAP).toContain(`('${slug}', ${String(CAPS[slug])})`);
  });

  it('only fills a NULL cap and a NULL job count, so an edited number is never overwritten', () => {
    expect(MONEY_CAP).toContain(`p."deep_research_max_cost_micro_usd_per_job" IS NULL`);
    expect(MONEY_CAP).toContain(`"deep_research_jobs_per_month" IS NULL`);
    expect(MONEY_CAP).toContain(`"slug" = 'unlimited'`);
  });

  const ROLLOUT_LADDER = LADDER.map(([slug, jobs, size]): [string, number | null, string] =>
    slug === 'free' ? [slug, 5, size] : [slug, jobs, size],
  );

  it.each(ROLLOUT_LADDER)(
    'moves %s in the rollout migration to its first numbers',
    (slug, jobs, size) => {
      const value = jobs === null ? 'NULL::INTEGER' : String(jobs);

      expect(ALLOWANCE).toContain(`('${slug}', ${value}, '${size}')`);
    },
  );

  it('covers exactly the seven system plans, no more', () => {
    expect(catalog.map((plan) => plan.slug).sort()).toEqual(LADDER.map(([slug]) => slug).sort());
    expect([...ALLOWANCE.matchAll(/^\s+\('(\w+)', /gm)]).toHaveLength(LADDER.length);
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
    expect(ALLOWANCE).toContain(`"deep_research_jobs_per_month" INTEGER DEFAULT 0`);
    expect(ALLOWANCE).toContain(
      `"deep_research_job_size" "DeepResearchJobSize" NOT NULL DEFAULT 'STANDARD'`,
    );
  });

  it('only fills rows still on the default, so an edited number is never overwritten', () => {
    expect(ALLOWANCE).toContain(`p."deep_research_jobs_per_month" = 0`);
    expect(ALLOWANCE).toContain(`p."deep_research_job_size" = 'STANDARD'`);
  });

  it('adds the feature key alone, in its own migration', () => {
    expect(FEATURE_KEY).toContain(`ADD VALUE IF NOT EXISTS 'DEEP_RESEARCH'`);
    expect(ALLOWANCE).not.toContain('ADD VALUE');
    expect(ALLOWANCE).not.toContain(`'DEEP_RESEARCH'`);
  });

  it('keeps the numbers out of the checksummed payload, so no boot warns', () => {
    expect(JSON.stringify(planCatalog.payload)).not.toContain('deepResearch');
  });
});
