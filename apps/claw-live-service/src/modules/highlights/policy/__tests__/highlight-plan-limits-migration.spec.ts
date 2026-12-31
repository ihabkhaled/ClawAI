import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import type { HighlightPolicyConfig } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_SOURCE_SECONDS_CEILING } from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_JOBS_PER_MONTH_CEILING } from '../constants/highlight-policy-schema.constants';
import { highlightPolicySchema } from '../schemas/highlight-policy.schema';

// The plan-limit migration (ADR-256) without a database: its target table is the seeder's table, the
// numbers sit inside the strict schema's bounds, and the SQL keeps its safety invariants. The SQL
// itself runs on real Postgres in highlight-plan-limits-migration.pg.spec.ts. The Prisma 8 baseline
// holds no data steps, so the released statement is kept here as a fixture.

// eslint-disable-next-line security/detect-non-literal-fs-filename -- this spec's own fixture
const SQL = readFileSync(
  join(__dirname, 'fixtures/20261202110000_highlight_plan_limits.sql'),
  'utf8',
);
const require = createRequire(import.meta.url);
const seeder = require('../../../../../prisma/seeders/highlight-policy.seeder.cjs') as {
  DEFAULT_POLICY_CONFIG: HighlightPolicyConfig;
};

type Targets = Record<string, { jobsPerMonth?: number; maxSourceSeconds?: number }>;

function targetsOf(sql: string): Targets {
  const start = sql.indexOf("targets CONSTANT JSONB := '");
  const open = sql.indexOf('{', start);
  const close = sql.indexOf("}'::jsonb", start);
  expect(start).toBeGreaterThan(-1);
  return JSON.parse(sql.slice(open, close + 1)) as Targets;
}

const TARGETS = targetsOf(SQL);
const CODE = SQL.replaceAll(/--.*$/gmu, '');
const OWNER_JOBS = { free: 10, starter: 20, plus: 40, pro: 80, team: 150, scale: 300, trial: 10 };
const OWNER_SECONDS = { free: 1800, starter: 3600, plus: 4500, trial: 1800 };

describe('the plan limits migration', () => {
  it('names exactly the owner numbers of 2026-12-02 and touches no other plan', () => {
    expect(Object.keys(TARGETS).sort()).toEqual(Object.keys(OWNER_JOBS).sort());
    for (const [slug, jobs] of Object.entries(OWNER_JOBS)) {
      expect(TARGETS[slug]?.jobsPerMonth).toBe(jobs);
    }
    for (const [slug, target] of Object.entries(TARGETS)) {
      expect(target.maxSourceSeconds).toBe(OWNER_SECONDS[slug as keyof typeof OWNER_SECONDS]);
    }
    expect(Object.keys(TARGETS)).not.toContain('admin');
    expect(Object.keys(TARGETS)).not.toContain('unlimited');
  });

  it('agrees with the seeder, so a new install and an old one end on the same numbers', () => {
    const { plans } = seeder.DEFAULT_POLICY_CONFIG;
    for (const [slug, target] of Object.entries(TARGETS)) {
      expect(plans[slug]?.jobsPerMonth).toBe(target.jobsPerMonth);
      if (target.maxSourceSeconds !== undefined) {
        expect(plans[slug]?.maxSourceSeconds).toBe(target.maxSourceSeconds);
      }
    }
    // The three plans the migration leaves alone are the ones that keep today's length.
    expect([plans['pro']?.maxSourceSeconds, plans['team']?.maxSourceSeconds]).toEqual([
      7200, 14400,
    ]);
    expect(plans['scale']?.maxSourceSeconds).toBe(14400);
  });

  it('stays inside the bounds of the strict schema (no ceiling is raised)', () => {
    for (const target of Object.values(TARGETS)) {
      expect(target.jobsPerMonth ?? 0).toBeLessThanOrEqual(HIGHLIGHT_JOBS_PER_MONTH_CEILING);
      expect(target.maxSourceSeconds ?? 0).toBeLessThanOrEqual(HIGHLIGHT_SOURCE_SECONDS_CEILING);
    }
    expect(highlightPolicySchema.safeParse(seeder.DEFAULT_POLICY_CONFIG).success).toBe(true);
  });

  it('publishes the way an admin save does and never changes anything else', () => {
    // The same advisory lock as the repository, the active version locked, the key moved before the insert.
    expect(SQL).toContain("pg_advisory_xact_lock(hashtextextended('highlight:policy', 0))");
    expect(SQL).toContain('FOR UPDATE');
    expect(SQL.indexOf('SET "active_key" = NULL')).toBeLessThan(SQL.indexOf('INSERT INTO'));
    expect(SQL).toContain('MAX("version") + 1');
    expect(SQL).toContain("'plan limits 2026-12-02");
    // created_by is left NULL, nothing is deleted, nothing is dropped.
    expect(CODE).not.toMatch(/created_by/iu);
    expect(SQL).not.toMatch(/\b(DELETE|DROP|TRUNCATE|ALTER)\b/u);
    // Only these two plan fields are written, and only upward.
    expect(SQL).toContain('current_value::text::numeric < field_target::text::numeric');
    expect(SQL).toContain('IF next_config IS NOT DISTINCT FROM previous_config THEN');
  });
});
