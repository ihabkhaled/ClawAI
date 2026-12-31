import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import { AutoSuggestRunRepository } from '../auto-suggest-run.repository';
import { SuggestionDeduplicationRepository } from '../suggestion-deduplication.repository';

describe.skipIf(!specDatabaseUrl)('auto-suggest repositories on PostgreSQL', () => {
  let runs: AutoSuggestRunRepository;
  let deduplications: SuggestionDeduplicationRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    runs = new AutoSuggestRunRepository(database.prisma);
    deduplications = new SuggestionDeduplicationRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('records a run from running to completed', async () => {
    const run = await runs.create({ jobType: 'INBOX_REPLY' });
    expect(run).toMatchObject({ status: 'RUNNING', completedAt: null });

    const done = await runs.complete({
      id: run.id,
      status: 'COMPLETED',
      candidateCount: 3,
      suggestionsCreated: 2,
      durationMs: 9,
      errorMessage: null,
    });
    expect(done).toMatchObject({ status: 'COMPLETED', candidateCount: 3, suggestionsCreated: 2 });
    expect(done.completedAt).toBeInstanceOf(Date);
    expect((await runs.listRecent(1000)).map((r) => r.id)).toContain(run.id);
    await expect(
      runs.complete({
        id: 'missing',
        status: 'FAILED',
        candidateCount: 0,
        suggestionsCreated: 0,
        durationMs: 1,
        errorMessage: 'x',
      }),
    ).rejects.toThrow('AutoSuggestRun');
  });

  it('remembers a suggestion until it expires, then sweeps it', async () => {
    const userId = uid('user');
    await deduplications.record(userId, 'o1', 'DRAFT', 'INBOX_REPLY', 1);
    await deduplications.record(userId, 'o2', 'DRAFT', 'INBOX_REPLY', -1);

    expect(await deduplications.exists(userId, 'o1', 'DRAFT')).toBe(true);
    expect(await deduplications.exists(userId, 'o2', 'DRAFT')).toBe(false);
    expect(await deduplications.exists(uid('user'), 'o1', 'DRAFT')).toBe(false);
    await deduplications.record(userId, 'o2', 'DRAFT', 'OTHER', 1);
    expect(await deduplications.exists(userId, 'o2', 'DRAFT')).toBe(true);

    await deduplications.record(userId, 'o3', 'DRAFT', 'INBOX_REPLY', -1);
    expect(await deduplications.sweepExpired(new Date(), 1)).toBe(1);
    expect(await deduplications.sweepExpired(new Date(), 100)).toBe(0);
    expect(await deduplications.exists(userId, 'o1', 'DRAFT')).toBe(true);
  });
});
