import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { FxQuoteRepository } from '../fx-quote.repository';

const NOW = Date.UTC(2026, 0, 10);

describe.skipIf(!specDatabaseUrl)('FxQuoteRepository on PostgreSQL', () => {
  let close: () => Promise<void>;
  let repository: FxQuoteRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    close = database.close;
    repository = new FxQuoteRepository(database.prisma);
  });

  afterAll(async () => close());

  it('returns the newest quote that is still valid, with exact rates', async () => {
    const baseCurrency = uid('USD');
    const quote = (day: number, expiresDay: number): ReturnType<FxQuoteRepository['create']> =>
      repository.create({
        baseCurrency,
        quoteCurrency: 'EGP',
        sourceRateScaled: 49_123_456_789_012_345n,
        safetyMarginBps: 150,
        finalRateScaled: 49_860_308_640_847_530n,
        source: 'test',
        fetchedAt: new Date(Date.UTC(2026, 0, day)),
        expiresAt: new Date(Date.UTC(2026, 0, expiresDay)),
      });
    const older = await quote(1, 30);
    const newer = await quote(2, 30);
    await quote(3, 5);

    const fresh = await repository.findFresh(baseCurrency, 'EGP', NOW);

    expect(fresh?.id).toBe(newer.id);
    expect(fresh?.finalRateScaled).toBe(49_860_308_640_847_530n);
    expect((await repository.findById(older.id))?.sourceRateScaled).toBe(49_123_456_789_012_345n);
    expect(await repository.findFresh(baseCurrency, 'SAR', NOW)).toBeNull();
    expect(await repository.findFresh(baseCurrency, 'EGP', Date.UTC(2027, 0, 1))).toBeNull();
  });
});
