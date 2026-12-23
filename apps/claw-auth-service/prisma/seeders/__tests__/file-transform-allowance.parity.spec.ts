// A fresh install (the catalogue) and an existing one (the migration's SQL) must give the seven system plans
// the same daily count of files made without AI.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const planCatalog = require('../plan-catalog.seeder.cjs');

type Definition = { slug: string; features: Record<string, unknown> };

const catalog: Definition[] = planCatalog.PLAN_CATALOG;
const MIGRATIONS = join(__dirname, '..', '..', 'migrations');
const sqlOf = (name: string): string =>
  readFileSync(join(MIGRATIONS, name, 'migration.sql'), 'utf8').replaceAll('\r\n', '\n');
const FEATURE_KEY = sqlOf('20261222100000_add_file_transform_feature');
const ALLOWANCE = sqlOf('20261222100100_plan_file_transform_allowance');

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
  it.each(LADDER)('gives %s %s files a day in the catalogue and the migration', (slug, limit) => {
    const plan = catalog.find((entry) => entry.slug === slug) as Definition;

    expect(plan.features['FILE_TRANSFORM']).toEqual({
      accessMode: 'LIMITED',
      limit,
      window: 'DAY',
    });
    expect(ALLOWANCE).toContain(`WHEN '${slug}' THEN ${String(limit)}\n`);
  });

  it('covers exactly the seven system plans; every other plan gets the Free number', () => {
    expect(catalog.map((plan) => plan.slug).sort()).toEqual(LADDER.map(([slug]) => slug).sort());
    expect([...ALLOWANCE.matchAll(/WHEN '\w+' THEN/g)]).toHaveLength(LADDER.length);
    expect(ALLOWANCE).toContain('ELSE 20\n');
  });

  it('never rewrites a rule that already exists', () => {
    expect(ALLOWANCE).toContain('ON CONFLICT ("plan_id", "feature") DO NOTHING');
    expect(ALLOWANCE).not.toMatch(/\bUPDATE "/);
  });

  it('adds the feature key alone, in its own earlier migration', () => {
    expect(FEATURE_KEY).toContain(`ADD VALUE IF NOT EXISTS 'FILE_TRANSFORM'`);
    expect(FEATURE_KEY).not.toContain('INSERT');
    expect(ALLOWANCE).not.toContain('ADD VALUE');
  });

  it('keeps the numbers out of the checksummed payload, so no boot warns', () => {
    expect(JSON.stringify(planCatalog.payload)).not.toContain('FILE_TRANSFORM');
  });
});
