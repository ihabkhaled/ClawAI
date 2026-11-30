// "Nobody gets less than today, nobody more until an administrator changes a number" (ADR-242).
// A Thread used to reserve one research, one judge and one critic run, so the tightest of those
// rules was the real limit. A fresh install (the catalog's `threads` block) and an existing one (the
// migration's SQL) must both put exactly that into the two Thread columns. The SQL itself is
// exercised against a real database in the QA record.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const planCatalog = require('../plan-catalog.seeder.cjs');

type Rule = { accessMode: string; limit: number | null; window: string };
type Definition = {
  slug: string;
  features: Record<string, Rule>;
  threads: { perMonth: number | null; lifetime: number | null };
};

const catalog: Definition[] = planCatalog.PLAN_CATALOG;
const MIGRATION = readFileSync(
  join(
    __dirname,
    '..',
    '..',
    'migrations',
    '20261130220100_plan_feature_access_and_thread_allowance',
    'migration.sql',
  ),
  'utf8',
);

const PER_MONTH: Record<string, number> = { DAY: 31, WEEK: 6, MONTH: 1, BILLING_PERIOD: 1 };

const smallest = (values: number[]): number | null =>
  values.length === 0 ? null : Math.min(...values);

function limitsBefore(plan: Definition): { perMonth: number | null; lifetime: number | null } {
  const rules = ['RESEARCH_MODE', 'JUDGE_MODE', 'CRITIC_REVIEW']
    .map((feature) => plan.features[feature])
    .filter((rule): rule is Rule => rule !== undefined);
  const limited = rules.filter((rule) => rule.accessMode === 'LIMITED');
  const monthly = limited
    .filter((rule) => rule.window !== 'LIFETIME')
    .map((rule) => (rule.limit ?? 0) * (PER_MONTH[rule.window] ?? 1));
  const off = rules.some((rule) => rule.accessMode === 'DISABLED');
  return {
    perMonth: smallest(off ? [0, ...monthly] : monthly),
    lifetime: smallest(
      limited.filter((rule) => rule.window === 'LIFETIME').map((rule) => rule.limit ?? 0),
    ),
  };
}

describe('the Thread allowance on rollout', () => {
  it.each([
    ['free', null, 1],
    ['starter', 1, null],
    ['plus', 5, null],
    ['pro', 50, null],
    ['team', null, null],
    ['scale', null, null],
    ['unlimited', null, null],
  ])('seeds %s with %s a month and %s for life, what it allowed before', (slug, month, life) => {
    const plan = catalog.find((entry) => entry.slug === slug) as Definition;

    expect(limitsBefore(plan)).toEqual({ perMonth: month, lifetime: life });
    expect(plan.threads).toEqual({ perMonth: month, lifetime: life });
    expect(planCatalog.threadAllowanceProjection(plan.threads)).toEqual({
      maxThreadGenerationsPerMonth: month,
      maxThreadGenerationsLifetime: life,
    });
  });

  it('keeps Thread numbers out of the feature rules, so no rule row is seeded for them', () => {
    for (const plan of catalog) {
      expect(plan.features['THREAD_GENERATION']).toBeUndefined();
    }
    expect(MIGRATION).not.toContain('INSERT INTO "plan_feature_rules"');
  });

  it('never changes the research, judge and critic rules chat and the labs use', () => {
    expect(MIGRATION).not.toMatch(/(UPDATE|DELETE FROM) "plan_feature_rules"/u);
  });

  it('backfills existing plans from their live rules with the same arithmetic', () => {
    expect(MIGRATION).toContain(`r."access_mode" = 'DISABLED' THEN 0`);
    expect(MIGRATION).toContain(`r."window" = 'WEEK' THEN COALESCE(r."limit", 0) * 6`);
    expect(MIGRATION).toContain(`r."window" = 'DAY' THEN COALESCE(r."limit", 0) * 31`);
    expect(MIGRATION).toContain(`r."window" = 'LIFETIME' THEN COALESCE(r."limit", 0)`);
    expect(MIGRATION).toContain(`IN ('RESEARCH_MODE', 'JUDGE_MODE', 'CRITIC_REVIEW')`);
  });

  it('counts Threads already generated, and gives a running job its old holds back', () => {
    expect(MIGRATION).toContain(`'fur_threadgen_' || b."id"`);
    expect(MIGRATION).toContain(`ON CONFLICT ("user_id", "feature", "request_id") DO NOTHING`);
    expect(MIGRATION).toContain(`b."status" = 'ACTIVE'`);
    expect(MIGRATION).toContain('ARRAY_APPEND(b."feature_reservation_ids"');
  });

  it('leaves every existing plan with all three features switched on', () => {
    const states = [...MIGRATION.matchAll(/"(\w+_access)" "PlanFeatureAccessState" NOT NULL/g)];

    expect(states.map((match) => match[1])).toEqual([
      'live_videos_access',
      'highlights_access',
      'thread_generation_access',
    ]);
    expect(MIGRATION).not.toMatch(/DEFAULT '(LOCKED|HIDDEN)'/);
  });

  it('gives LIVE_USE only to custom roles that someone holds', () => {
    expect(MIGRATION).toContain('r."is_system" = FALSE');
    expect(MIGRATION).toContain('EXISTS (SELECT 1 FROM "users" AS u WHERE u."role_id" = r."id")');
  });
});
