// The catalogue gives the seven system plans their daily count of files made without AI.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const planCatalog = require('../plan-catalog.seeder.cjs');

type Definition = { slug: string; features: Record<string, unknown> };

const catalog: Definition[] = planCatalog.PLAN_CATALOG;
const baseline = (): string => {
  const app = join(__dirname, '..', '..', 'migrations', 'app');
  const name = readdirSync(app).find((entry) => entry.endsWith('_baseline')) ?? '';
  return readFileSync(join(app, name, 'ops.json'), 'utf8').replaceAll('\\"', '"');
};
const seeder = (): string => readFileSync(join(__dirname, '..', 'plan-catalog.seeder.cjs'), 'utf8');
const contract = (): string =>
  readFileSync(join(__dirname, '..', '..', 'contract.prisma'), 'utf8').replaceAll(/ +/gu, ' ');

// Owner decision 2026-12-22.
const LADDER: [string, number][] = [
  ['free', 20],
  ['starter', 60],
  ['plus', 150],
  ['pro', 500],
  ['team', 2000],
  ['scale', 2000],
  ['unlimited', 2000],
];

describe('the daily file-transform allowance on rollout', () => {
  it.each(LADDER)('gives %s %s files a day in the catalogue', (slug, limit) => {
    const plan = catalog.find((entry) => entry.slug === slug) as Definition;

    expect(plan.features['FILE_TRANSFORM']).toEqual({
      accessMode: 'LIMITED',
      limit,
      window: 'DAY',
    });
  });

  it('covers exactly the seven system plans', () => {
    expect(catalog.map((plan) => plan.slug).sort()).toEqual(LADDER.map(([slug]) => slug).sort());
  });

  it('never rewrites a rule that already exists', () => {
    expect(baseline()).toContain(
      'CREATE UNIQUE INDEX "plan_feature_rules_plan_id_feature_key" ON "public"."plan_feature_rules" ("plan_id", "feature")',
    );
    expect(seeder()).toContain("{ onConflict: 'skip' }");
    expect(seeder()).not.toMatch(/PlanFeatureRule[^;]*\.(update|upsert)/u);
  });

  it('has the feature key', () => {
    expect(contract()).toContain('FILE_TRANSFORM = "FILE_TRANSFORM"');
  });

  it('keeps the numbers out of the checksummed payload, so no boot warns', () => {
    expect(JSON.stringify(planCatalog.payload)).not.toContain('FILE_TRANSFORM');
  });
});
