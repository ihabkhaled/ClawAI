import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DomainTag } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { LearnedScoreRepository } from '../learned-score.repository';

describe.skipIf(!specDatabaseUrl)('LearnedScoreRepository on PostgreSQL', () => {
  let repository: LearnedScoreRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new LearnedScoreRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('counts each signal on one row per key and keeps the latest success rate', async () => {
    const profileKey = randomUUID();
    const key = { profileKey, domain: DomainTag.LEGAL, taskFamily: 'qa' };
    const first = await repository.upsert({
      ...key,
      successRate: 0.5,
      counterField: 'judgeRevised',
    });
    await repository.upsert({ ...key, successRate: 0.6, counterField: 'judgeRevised' });
    const third = await repository.upsert({
      ...key,
      successRate: 0.7,
      counterField: 'feedbackPositive',
    });
    await repository.upsert({
      ...key,
      domain: DomainTag.CODING,
      successRate: 1,
      counterField: 'fallbackTriggered',
    });

    expect(first).toMatchObject({ judgeRevised: 1, totalRoutes: 1, successRate: 0.5 });
    expect(third).toMatchObject({
      id: first.id,
      judgeRevised: 2,
      feedbackPositive: 1,
      feedbackNegative: 0,
      judgeVerified: 0,
      judgeEscalated: 0,
      fallbackTriggered: 0,
      totalRoutes: 3,
      successRate: 0.7,
    });
    expect(await repository.findByKey(profileKey, DomainTag.LEGAL, 'qa')).toEqual(third);
    expect(await repository.findByKey(profileKey, DomainTag.LEGAL, 'other')).toBeNull();
    expect(await repository.listForProfile(profileKey)).toHaveLength(2);
  });

  it('loses no count when signals arrive together', async () => {
    const input = {
      profileKey: randomUUID(),
      domain: DomainTag.GENERAL,
      taskFamily: 'qa',
      successRate: 0.5,
      counterField: 'judgeVerified' as const,
    };

    await Promise.all(Array.from({ length: 5 }, () => repository.upsert(input)));

    expect(await repository.listForProfile(input.profileKey)).toMatchObject([
      { judgeVerified: 5, totalRoutes: 5 },
    ]);
  });
});
