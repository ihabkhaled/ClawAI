import {
  openPgDatabase,
  type PgDatabase,
  runStatement,
} from '../../__tests__/support/highlight-pg.helper';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { Global, type INestApplication, Module, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { HighlightPlanLimitsResponse, HighlightPolicyConfig } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HighlightPlansModule } from '../highlight-plans.module';
import { HighlightPolicyModule } from '../highlight-policy.module';

// `GET /highlights/plans` end to end on REAL Postgres: the old seeded policy, the plan-limit migration
// (ADR-256), then the route through the real policy service and repository. Skipped unless
// HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a THROWAWAY database that has the live-service
// migrations applied (never the app's own database): it empties the policy table.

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

/** The numbers production holds before the migration. */
const OLD_JOBS: Record<string, number> = {
  free: 1,
  starter: 2,
  trial: 2,
  plus: 4,
  pro: 15,
  team: 40,
  scale: 40,
};

const databaseModule = (client: PgDatabase): Type<unknown> => {
  @Global()
  @Module({
    providers: [{ provide: PrismaService, useValue: client }],
    exports: [PrismaService],
  })
  class RealDatabaseModule {}
  return RealDatabaseModule;
};

describe.skipIf(OWNER_URL === '')('GET /highlights/plans on real Postgres', () => {
  let prisma: PgDatabase;
  let app: INestApplication;
  let base = '';

  beforeAll(async () => {
    prisma = openPgDatabase(OWNER_URL);
    await prisma.orm.public.HighlightPolicyVersion.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
    const before = structuredClone(seeder.DEFAULT_POLICY_CONFIG);
    before.featureEnabled = false;
    for (const [slug, plan] of Object.entries(before.plans)) {
      if (slug in OLD_JOBS)
        Object.assign(plan, { jobsPerMonth: OLD_JOBS[slug], maxSourceSeconds: 900 });
    }
    await prisma.orm.public.HighlightPolicyVersion.create({
      version: 1,
      activeKey: 'active',
      config: before,
    });
    await runStatement(prisma, MIGRATION);

    const testing = await Test.createTestingModule({
      imports: [databaseModule(prisma), HighlightPolicyModule, HighlightPlansModule],
    }).compile();
    app = testing.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
    await prisma.orm.public.HighlightPolicyVersion.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
    await prisma.close();
  });

  it('serves the migrated numbers to a visitor while the feature is off, and nothing else', async () => {
    const response = await fetch(`${base}/highlights/plans`);
    const text = await response.text();
    const body = JSON.parse(text) as HighlightPlanLimitsResponse;

    expect(response.status).toBe(200);
    expect(body.policyVersion).toBe(2);
    expect(
      body.plans.map((plan) => [plan.slug, plan.jobsPerMonth, plan.maxSourceSeconds / 60]),
    ).toEqual([
      ['free', 10, 30],
      ['starter', 20, 60],
      ['plus', 40, 75],
      ['pro', 80, 15],
      ['team', 150, 15],
      ['scale', 300, 15],
      ['trial', 10, 30],
    ]);
    expect(text).not.toMatch(/price|admin|unlimited|platformModelChains/iu);
  });

  it('answers 503 with no numbers once the policy is gone', async () => {
    await prisma.orm.public.HighlightPolicyVersion.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
    // The service keeps its own answer for 30 s: a new process stands in for "after the cache".
    const testing = await Test.createTestingModule({
      imports: [databaseModule(prisma), HighlightPolicyModule, HighlightPlansModule],
    }).compile();
    const fresh = testing.createNestApplication({ logger: false });
    await fresh.listen(0, '127.0.0.1');
    try {
      const response = await fetch(`${await fresh.getUrl()}/highlights/plans`);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        statusCode: 503,
        message: 'HIGHLIGHT_POLICY_UNAVAILABLE',
        errorCode: 'HIGHLIGHT_POLICY_UNAVAILABLE',
      });
    } finally {
      await fresh.close();
    }
  });
});
