// "Nobody gets less than today, nobody more until an administrator changes a number" (ADR-242).
// A Thread used to reserve one research, one judge and one critic run, so the tightest of those
// rules was the real limit. The catalog's `threads` block must put exactly that into the two Thread
// columns.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const planCatalog = require('../plan-catalog.seeder.cjs');

type Rule = { accessMode: string; limit: number | null; window: string };
type Definition = {
  slug: string;
  features: Record<string, Rule>;
  threads: { perMonth: number | null; lifetime: number | null };
};

const catalog: Definition[] = planCatalog.PLAN_CATALOG;
const baseline = (): string => {
  const app = join(__dirname, '..', '..', 'migrations', 'app');
  const name = readdirSync(app).find((entry) => entry.endsWith('_baseline')) ?? '';
  return readFileSync(join(app, name, 'ops.json'), 'utf8').replaceAll('\\"', '"');
};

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
  });

  it('leaves every existing plan with all three features switched on', () => {
    for (const column of ['live_videos_access', 'highlights_access', 'thread_generation_access']) {
      expect(baseline()).toContain(
        `"${column}" "PlanFeatureAccessState" DEFAULT 'ENABLED'::"PlanFeatureAccessState" NOT NULL`,
      );
    }
  });
});
