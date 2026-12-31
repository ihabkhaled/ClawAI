import { openPgDatabase, type PgDatabase } from '../../__tests__/support/highlight-pg.helper';
import 'reflect-metadata';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { HighlightSourceFetchConfigRepository } from '../repositories/highlight-source-fetch-config.repository';
import { HighlightSourceFetchDayRepository } from '../repositories/highlight-source-fetch-day.repository';

// ADR-302 on REAL Postgres: the daily paid-call cap holds under concurrent replicas, and the migration's
// checks hold. Skipped unless HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a THROWAWAY database that has
// the live-service migrations applied (never the app's own database).
const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';
const DAY = '2099-01-01';

let prisma: PgDatabase;
let days: HighlightSourceFetchDayRepository;
let configs: HighlightSourceFetchConfigRepository;

describe.skipIf(OWNER_URL === '')('the paid fetch settings and counter on real Postgres', () => {
  beforeAll(() => {
    prisma = openPgDatabase(OWNER_URL);
    days = new HighlightSourceFetchDayRepository(prisma as never);
    configs = new HighlightSourceFetchConfigRepository(prisma as never);
  });

  afterAll(async () => {
    await prisma.close();
  });

  beforeEach(async () => {
    await prisma.orm.public.HighlightSourceFetchDay.where({ day: DAY }).deleteAndCount();
    await prisma.orm.public.HighlightSourceFetchConfig.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
  });

  it('never lets twenty concurrent admits pass a cap of five, whatever the mix of kinds', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        days.admit(DAY, index % 2 === 0 ? 'facts' : 'link', 5),
      ),
    );

    expect(results.filter(Boolean)).toHaveLength(5);
    expect(await days.count(DAY)).toBe(5);
  });

  it('admits nothing at a cap of 0 and writes no row', async () => {
    expect(await days.admit(DAY, 'link', 0)).toBe(false);
    expect(await days.count(DAY)).toBe(0);
  });

  it('keeps the two kinds in their own columns', async () => {
    await days.admit(DAY, 'facts', 10);
    await days.admit(DAY, 'link', 10);
    await days.admit(DAY, 'link', 10);

    const row = await prisma.orm.public.HighlightSourceFetchDay.where({ day: DAY }).first();
    expect(row).toMatchObject({ factsCalls: 1, linkCalls: 2 });
  });

  it('refuses a day that is not a UTC date', async () => {
    await expect(days.admit('tomorrow', 'facts', 5)).rejects.toThrow();
  });

  it('saves and finds the one settings row, and refuses a value outside the bounds', async () => {
    expect(await configs.find()).toBeNull();
    const saved = await configs.save({
      enabled: false,
      apiTokenCipher: null,
      quality: 480,
      maxAttemptsPerJob: 3,
      maxCallsPerDay: 10,
      requestTimeoutSeconds: 60,
      updatedBy: 'admin-1',
    });

    expect(saved).toMatchObject({ quality: 480, maxAttemptsPerJob: 3, updatedBy: 'admin-1' });
    expect(await configs.find()).toMatchObject({ quality: 480 });
    await expect(
      configs.save({ ...saved, quality: 144 as never, apiTokenCipher: null, updatedBy: 'admin-1' }),
    ).rejects.toThrow();
    await expect(
      configs.save({ ...saved, maxAttemptsPerJob: 6, apiTokenCipher: null, updatedBy: 'admin-1' }),
    ).rejects.toThrow();
  });
});
