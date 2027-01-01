import type { InputJsonObject } from '../../contracts/types/highlight-json.types';
import {
  openPgDatabase,
  type PgDatabase,
  runStatement,
} from '../../__tests__/support/highlight-pg.helper';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import type { HighlightPolicyConfig } from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { highlightPolicySchema } from '../schemas/highlight-policy.schema';

// The 2026-12-02 plan-limit migration on REAL Postgres. Skipped unless HIGHLIGHT_PG_SPEC_OWNER_URL
// names the owner of a THROWAWAY database that has the live-service migrations applied (never the
// app's own database): it empties the policy table.

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';
// eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own migration file
const MIGRATION = readFileSync(
  join(__dirname, 'fixtures/20261202110000_highlight_plan_limits.sql'),
  'utf8',
);

const require = createRequire(import.meta.url);
const seeder = require('../../../../../prisma/seeders/highlight-policy.seeder.cjs') as {
  DEFAULT_POLICY_CONFIG: HighlightPolicyConfig;
};

/** What production holds before the migration: jobs a month and longest video, in seconds. */
const OLD: Record<string, [jobsPerMonth: number | null, maxSourceSeconds: number]> = {
  free: [1, 900],
  starter: [2, 1800],
  trial: [2, 1800],
  plus: [4, 3600],
  pro: [15, 7200],
  team: [40, 14400],
  scale: [40, 14400],
  unlimited: [null, 14400],
  admin: [null, 14400],
};
const NEW_JOBS: Record<string, number> = {
  free: 10,
  starter: 20,
  trial: 10,
  plus: 40,
  pro: 80,
  team: 150,
  scale: 300,
};
const NEW_SECONDS: Record<string, number> = { free: 1800, starter: 3600, trial: 1800, plus: 4500 };

type Plans = HighlightPolicyConfig['plans'];

/** The seeded policy as it was stored before: the feature on, the old numbers. */
function storedBefore(): HighlightPolicyConfig {
  const config = structuredClone(seeder.DEFAULT_POLICY_CONFIG);
  config.featureEnabled = true;
  for (const [slug, [jobs, seconds]] of Object.entries(OLD)) {
    const plan = config.plans[slug];
    if (plan) Object.assign(plan, { jobsPerMonth: jobs, maxSourceSeconds: seconds });
  }
  return config;
}

/** The migration's result, written out by hand from the owner's table. */
function expectedAfter(before: HighlightPolicyConfig): HighlightPolicyConfig {
  const after = structuredClone(before);
  for (const [slug, plan] of Object.entries(after.plans)) {
    if (slug in NEW_JOBS) plan.jobsPerMonth = NEW_JOBS[slug] ?? null;
    if (slug in NEW_SECONDS) plan.maxSourceSeconds = NEW_SECONDS[slug] ?? plan.maxSourceSeconds;
  }
  return after;
}

let prisma: PgDatabase;

const rows = () =>
  prisma.orm.public.HighlightPolicyVersion.orderBy((row) => row.version.asc()).all();
const migrate = (): Promise<unknown> => runStatement(prisma, MIGRATION);

async function store(config: object, version = 7): Promise<void> {
  await prisma.orm.public.HighlightPolicyVersion.create({
    version,
    activeKey: 'active',
    config: config as InputJsonObject,
  });
}

describe.skipIf(OWNER_URL === '')('the plan limits migration on real Postgres', () => {
  beforeAll(() => {
    prisma = openPgDatabase(OWNER_URL);
  });

  beforeEach(async () => {
    await prisma.orm.public.HighlightPolicyVersion.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
  });

  afterAll(async () => {
    await prisma.orm.public.HighlightPolicyVersion.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
    await prisma.close();
  });

  it('publishes a new active version with the owner numbers and nothing else changed', async () => {
    const before = storedBefore();
    await store(before);

    await migrate();

    const [previous, next] = await rows();
    expect(previous).toMatchObject({ version: 7, activeKey: null, config: before });
    expect(next).toMatchObject({
      version: 8,
      activeKey: 'active',
      createdBy: null,
      config: expectedAfter(before),
    });
    expect(next?.note).toContain('plan limits 2026-12-02');
    expect(next?.note).toContain('copy of version 7');
    // The strict schema, with its bounds, accepts both: the old version can still be rolled back to.
    expect(highlightPolicySchema.safeParse(next?.config).success).toBe(true);
    expect(highlightPolicySchema.safeParse(previous?.config).success).toBe(true);
    // One active row, so the unique active key holds.
    expect((await rows()).filter((row) => row.activeKey !== null)).toHaveLength(1);
  });

  it('leaves admin, unlimited, the default plan and every other key as they were', async () => {
    const before = storedBefore();
    await store(before);

    await migrate();

    const next = (await rows())[1]?.config as unknown as HighlightPolicyConfig;
    const { plans: afterPlans, ...restAfter } = next;
    const { plans: beforePlans, ...restBefore } = before;
    expect(restAfter).toEqual(restBefore);
    expect(afterPlans['admin']).toEqual(beforePlans['admin']);
    expect(afterPlans['unlimited']).toEqual(beforePlans['unlimited']);
    expect(afterPlans['unlimited']?.jobsPerMonth).toBeNull();
    for (const slug of ['pro', 'team', 'scale']) {
      expect(afterPlans[slug]?.maxSourceSeconds).toBe(beforePlans[slug]?.maxSourceSeconds);
    }
    // Only the two fields differ on a changed plan.
    const { jobsPerMonth, maxSourceSeconds, ...proRest } = afterPlans['pro'] as Plans[string];
    const {
      jobsPerMonth: oldJobs,
      maxSourceSeconds: oldSeconds,
      ...proOld
    } = beforePlans['pro'] as Plans[string];
    expect([jobsPerMonth, maxSourceSeconds, oldJobs, oldSeconds]).toEqual([80, 7200, 15, 7200]);
    expect(proRest).toEqual(proOld);
  });

  it('does nothing a second time and nothing on an install that already has the numbers', async () => {
    await store(storedBefore());
    await migrate();
    await migrate();
    expect(await rows()).toHaveLength(2);

    await prisma.orm.public.HighlightPolicyVersion.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
    await store({ ...structuredClone(seeder.DEFAULT_POLICY_CONFIG), featureEnabled: true });
    await migrate();
    expect(await rows()).toHaveLength(1);
  });

  it('does nothing on an empty table', async () => {
    await migrate();
    expect(await rows()).toHaveLength(0);
  });

  it("never lowers an administrator's higher number and keeps unlimited as unlimited", async () => {
    const before = storedBefore();
    Object.assign(before.plans['free'] as Plans[string], {
      jobsPerMonth: 50,
      maxSourceSeconds: 3600,
    });
    Object.assign(before.plans['pro'] as Plans[string], { jobsPerMonth: null });
    await store(before);

    await migrate();

    const next = (await rows())[1]?.config as unknown as HighlightPolicyConfig;
    expect(next.plans['free']).toMatchObject({ jobsPerMonth: 50, maxSourceSeconds: 3600 });
    expect(next.plans['pro']?.jobsPerMonth).toBeNull();
    expect(next.plans['starter']).toMatchObject({ jobsPerMonth: 20, maxSourceSeconds: 3600 });
  });

  it('does not add a plan row that does not exist', async () => {
    const before = storedBefore();
    delete before.plans['trial'];
    delete before.plans['scale'];
    await store(before);

    await migrate();

    const next = (await rows())[1]?.config as unknown as HighlightPolicyConfig;
    expect(Object.keys(next.plans).sort()).toEqual(Object.keys(before.plans).sort());
    expect(highlightPolicySchema.safeParse(next).success).toBe(true);
  });
});
