// The Deep research start switch on an existing install: filled only where empty, so an administrator's own value
// survives, and derived from the plan's own monthly count so a plan turned off stays off. Retention is a setting.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vi } from 'vitest';

import { deepResearchRetentionByPlan } from '../../../src/modules/deep-research-allowance/settings/deep-research-retention.settings';

import { prismaDouble } from '../../../src/infrastructure/database/prisma/__tests__/support/prisma-double.helper';
const seeder = require('../plan-deep-research-access.seeder.cjs');
const planCatalog = require('../plan-catalog.seeder.cjs');

type Row = {
  id: string;
  slug: string;
  isDefault: boolean;
  deepResearchJobsPerMonth: number | null;
  deepResearchStartAllowed: boolean | null;
};

type Where = { id: string } & Partial<Record<keyof Row, unknown>>;

const row = (slug: string, over: Partial<Row> = {}): Row => ({
  id: `id-${slug}`,
  slug,
  isDefault: slug === 'free',
  deepResearchJobsPerMonth: 10,
  deepResearchStartAllowed: null,
  ...over,
});

// A plan table that honours `where: { column: null }` the way Prisma does.
function fakePrisma(rows: Row[]) {
  const updateMany = vi.fn(async ({ where, data }: { where: Where; data: Partial<Row> }) => {
    const found = rows.find((entry) => entry.id === where.id);
    const [column] = Object.keys(data) as (keyof Row)[];
    if (found === undefined || column === undefined || found[column] !== null) {
      return { count: 0 };
    }
    Object.assign(found, data);
    return { count: 1 };
  });
  const findMany = vi.fn(async () => rows.map((entry) => ({ ...entry })));
  return prismaDouble({ plan: { findMany, updateMany } });
}

const facts = (rows: Row[]) =>
  Object.fromEntries(rows.map((entry) => [entry.slug, entry.deepResearchStartAllowed]));

const SYSTEM = ['free', 'starter', 'plus', 'pro', 'team', 'scale', 'unlimited'];

describe('plan-deep-research-access seeder', () => {
  it('fills the seven system plans: only free may not start', async () => {
    const rows = SYSTEM.map((slug) =>
      row(slug, slug === 'unlimited' ? { deepResearchJobsPerMonth: null } : {}),
    );

    const result = await seeder.run(fakePrisma(rows));

    expect(facts(rows)).toEqual({
      free: false,
      starter: true,
      plus: true,
      pro: true,
      team: true,
      scale: true,
      unlimited: true,
    });
    expect(result).toEqual({ switches: 7, switchedOff: [] });
  });

  it('keeps every value already there, false included', async () => {
    const rows = [
      row('starter', { deepResearchStartAllowed: false }),
      row('free', { deepResearchStartAllowed: true }),
    ];

    const result = await seeder.run(fakePrisma(rows));

    expect(facts(rows)).toEqual({ starter: false, free: true });
    expect(result).toEqual({ switches: 0, switchedOff: [] });
  });

  it('leaves a plan an administrator switched off (0 jobs) switched off', async () => {
    const rows = [row('pro', { deepResearchJobsPerMonth: 0 })];

    const result = await seeder.run(fakePrisma(rows));

    expect(facts(rows)).toEqual({ pro: false });
    // Named, so a person can check it before a price policy starts reading the switch.
    expect(result.switchedOff).toEqual(['pro']);
  });

  it('derives a custom plan from its own monthly count', async () => {
    const rows = [
      row('acme', { deepResearchJobsPerMonth: 3 }),
      row('acme-off', { deepResearchJobsPerMonth: 0 }),
      row('acme-default', { isDefault: true }),
    ];

    await seeder.run(fakePrisma(rows));

    expect(facts(rows)).toEqual({ acme: true, 'acme-off': false, 'acme-default': false });
  });

  it('writes nothing on a second run', async () => {
    const rows = SYSTEM.map((slug) => row(slug));
    const prisma = fakePrisma(rows);
    await seeder.run(prisma);

    expect(await seeder.run(prisma)).toEqual({ switches: 0, switchedOff: [] });
  });

  it('has a retention setting for every paid plan the catalogue ships', () => {
    const paid = planCatalog.PLAN_CATALOG.map((plan: { slug: string }) => plan.slug).filter(
      (slug: string) => slug !== seeder.FREE_SLUG,
    );

    expect(Object.keys(deepResearchRetentionByPlan).sort()).toEqual([...paid].sort());
  });

  it('runs after the catalogue on every boot', () => {
    const seed = readFileSync(join(__dirname, '..', '..', 'seed.cjs'), 'utf8');
    const catalogue = seed.indexOf('runVersionedSeeder(db, planCatalogSeeder)');
    const access = seed.indexOf('runVersionedSeeder(db, planDeepResearchAccessSeeder)');

    expect(catalogue).toBeGreaterThan(-1);
    expect(access).toBeGreaterThan(catalogue);
  });
});
