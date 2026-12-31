import type { InputJsonObject } from '../../contracts/types/highlight-json.types';
import {
  openPgDatabase,
  type PgDatabase,
  runStatement,
} from '../../__tests__/support/highlight-pg.helper';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { highlightPolicySchema } from '../schemas/highlight-policy.schema';

// The 2026-12-01 policy migration on REAL Postgres. Skipped unless HIGHLIGHT_PG_SPEC_OWNER_URL
// names the owner of a THROWAWAY database that has the live-service migrations applied (never the
// app's own database): it empties the policy table.

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';
// eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own migration file
const MIGRATION = readFileSync(
  join(__dirname, 'fixtures/20261201090000_highlight_vision_picks_optional.sql'),
  'utf8',
);

const require = createRequire(import.meta.url);
const seeder = require('../../../../../prisma/seeders/highlight-policy.seeder.cjs') as {
  DEFAULT_POLICY_CONFIG: Record<string, unknown>;
};
/** What production holds before this migration: the old default, with the feature switched on. */
const STORED = { ...seeder.DEFAULT_POLICY_CONFIG, featureEnabled: true, minVisionModels: 2 };

let prisma: PgDatabase;

const rows = () =>
  prisma.orm.public.HighlightPolicyVersion.orderBy((row) => row.version.asc()).all();
const migrate = (): Promise<unknown> => runStatement(prisma, MIGRATION);

async function store(config: object): Promise<void> {
  await prisma.orm.public.HighlightPolicyVersion.create({
    version: 4,
    activeKey: 'active',
    config: config as InputJsonObject,
  });
}

describe.skipIf(OWNER_URL === '')('the optional seeing picks migration on real Postgres', () => {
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

  it('publishes a new active version that differs in minVisionModels only', async () => {
    await store(STORED);

    await migrate();

    const [previous, next] = await rows();
    expect(previous).toMatchObject({ version: 4, activeKey: null, config: STORED });
    expect(next).toMatchObject({
      version: 5,
      activeKey: 'active',
      createdBy: null,
      config: { ...STORED, minVisionModels: 0 },
    });
    expect(next?.note).toContain('copy of version 4');
    expect(highlightPolicySchema.safeParse(next?.config).success).toBe(true);
    // The old version stays readable, so an administrator can roll back to it.
    expect(highlightPolicySchema.safeParse(previous?.config).success).toBe(true);
  });

  it.each([0, 1, 3])("leaves an administrator's own value %i alone", async (minVisionModels) => {
    await store({ ...STORED, minVisionModels });

    await migrate();

    expect(await rows()).toHaveLength(1);
  });

  it('does nothing on an empty table and nothing on a second run', async () => {
    await migrate();
    expect(await rows()).toHaveLength(0);

    await store(STORED);
    await migrate();
    await migrate();

    expect(await rows()).toHaveLength(2);
  });
});
