import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  ago,
  makeConnector,
  makeObject,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { DigestActionItemExtractorManager } from '../../managers/digest-action-item-extractor.manager';
import { DigestBuilderManager } from '../../managers/digest-builder.manager';
import { DigestOrchestratorManager } from '../../managers/digest-orchestrator.manager';
import { DigestRepository } from '../digest.repository';

describe.skipIf(!specDatabaseUrl)('digest build and schedule on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: DigestRepository;
  let builder: DigestBuilderManager;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new DigestRepository(prisma);
    builder = new DigestBuilderManager(prisma, repository);
  });

  afterAll(async () => close());

  it('groups the window by provider with counts and the newest titles', async () => {
    const github = await makeConnector(prisma);
    const userId = github.userId;
    for (const [title, age] of [
      ['a', 4000],
      ['b', 3000],
      ['c', 2000],
      ['d', 1000],
    ] as const) {
      await makeObject(prisma, github, { title, externalUpdatedAt: ago(age) });
    }
    await makeObject(prisma, github, {
      provider: 'SLACK',
      title: 's',
      externalUpdatedAt: ago(1000),
    });
    await makeObject(prisma, github, { title: 'old', externalUpdatedAt: ago(30 * 86_400_000) });

    const snapshot = await builder.build({ userId, scope: 'DAILY', snapshotDate: new Date() });

    expect(snapshot.errorMessage).toBeNull();
    expect(snapshot.sections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ provider: 'GITHUB', highlights: ['d', 'c', 'b'] }),
        expect.objectContaining({ provider: 'SLACK', highlights: ['s'] }),
      ]),
    );
    expect(JSON.stringify(snapshot.sections)).toContain('4 items updated');
  });

  it('builds for a user whose local hour is due and stamps the run', async () => {
    const userId = uid('user');
    const hour = new Date().getUTCHours();
    await repository.upsertPreference(userId, { dailyHourLocal: hour, weeklyEnabled: false });
    const extract = vi.fn().mockRejectedValue(new Error('no model'));
    const orchestrator = new DigestOrchestratorManager(prisma, builder, {
      extract,
    } as unknown as DigestActionItemExtractorManager);

    await orchestrator.tick();

    expect((await repository.findPreferenceByUserId(userId))?.lastDailyAt).toBeInstanceOf(Date);
    expect(await repository.listForUser(userId, 'DAILY', 5)).toHaveLength(1);
    await orchestrator.triggerForUser(userId, 'WEEKLY', new Date());
    expect(await repository.listForUser(userId, 'WEEKLY', 5)).toHaveLength(1);
  });
});
