import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import { DigestService } from '../../services/digest.service';
import { DigestRepository } from '../digest.repository';

describe.skipIf(!specDatabaseUrl)('DigestRepository on PostgreSQL', () => {
  let repository: DigestRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new DigestRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const snapshot = (userId: string, date: string, errorMessage: string | null = null) =>
    repository.upsert({
      userId,
      scope: 'DAILY',
      snapshotDate: new Date(date),
      sections: [{ provider: 'GITHUB' }, 3],
      actionItemSuggestionIds: ['a', 1],
      modelUsed: 'm',
      durationMs: 4,
      errorMessage,
    });

  it('keeps one snapshot per UTC day and reads it back as a calendar date', async () => {
    const userId = uid('user');
    const first = await snapshot(userId, '2026-02-01T00:30:00Z');
    const again = await snapshot(userId, '2026-02-01T23:30:00Z', 'retry');
    await snapshot(userId, '2026-02-02T12:00:00Z');

    expect(again).toMatchObject({
      id: first.id,
      snapshotDate: '2026-02-01',
      errorMessage: 'retry',
    });
    const today = await repository.findToday(userId, 'DAILY', new Date('2026-02-01T12:00:00Z'));
    expect(today?.id).toBe(first.id);
    expect(await repository.findToday(userId, 'WEEKLY', new Date('2026-02-01'))).toBeNull();
    expect((await repository.listForUser(userId, 'DAILY', 10)).map((s) => s.snapshotDate)).toEqual([
      '2026-02-02',
      '2026-02-01',
    ]);
    expect(await repository.listForUser(userId, 'DAILY', 0)).toHaveLength(1);

    await repository.linkActionItemSuggestions(first.id, ['q1', 'q2']);
    const service = new DigestService(repository);
    expect(await service.getToday(userId, 'DAILY', new Date('2026-02-01'))).toMatchObject({
      snapshotDate: '2026-02-01',
      sections: [{ provider: 'GITHUB' }],
      actionItemSuggestionIds: ['q1', 'q2'],
    });
    await expect(repository.linkActionItemSuggestions('missing', [])).rejects.toThrow(
      'DigestSnapshot',
    );
  });

  it('creates preferences with defaults and changes only what is given', async () => {
    const userId = uid('user');
    expect(await repository.findPreferenceByUserId(userId)).toBeNull();
    const created = await repository.upsertPreference(userId, {});
    const updated = await repository.upsertPreference(userId, { dailyHourLocal: 6 });

    expect(created).toMatchObject({
      dailyEnabled: true,
      weeklyEnabled: true,
      dailyHourLocal: 8,
      weeklyDayOfWeek: 5,
      weeklyHourLocal: 8,
      timezone: 'UTC',
      providers: [],
    });
    expect(updated).toMatchObject({ id: created.id, dailyHourLocal: 6, weeklyHourLocal: 8 });
    const other = await repository.upsertPreference(uid('user'), {
      dailyEnabled: false,
      weeklyEnabled: false,
      weeklyDayOfWeek: 1,
      weeklyHourLocal: 9,
      timezone: 'Africa/Cairo',
      providers: ['GITHUB'],
    });
    expect(other).toMatchObject({ dailyEnabled: false, providers: ['GITHUB'], weeklyHourLocal: 9 });
  });
});
