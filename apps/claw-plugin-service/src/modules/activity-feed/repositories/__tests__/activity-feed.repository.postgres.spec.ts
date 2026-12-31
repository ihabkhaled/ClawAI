import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  serverRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ActivityFeedRepository } from '../activity-feed.repository';

// No other spec writes rows this late, so `since` below holds only these rows.
const at = (minute: number): Date => new Date(Date.UTC(3000, 0, 1, 0, minute));

describe.skipIf(!specDatabaseUrl)('ActivityFeedRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: ActivityFeedRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new ActivityFeedRepository(prisma);
  });

  afterAll(async () => close());

  const invocation = async (createdAt: Date): Promise<string> => {
    const row = await prisma.orm.public.PluginInvocation.create({
      userId: uid('user'),
      toolName: 'search',
      surface: 'chat',
      status: 'OK',
      riskLevel: 'READ',
      argsHash: 'h',
      argsPreview: 'private',
      createdAt,
    });
    return row.id;
  };

  it('pages calls oldest first, from a time or after a cursor that breaks ties by id', async () => {
    await invocation(at(0));
    const tied = [await invocation(at(2)), await invocation(at(2))].sort();
    const last = await invocation(at(3));

    const since = await repository.listInvocations(null, at(1), 10);
    expect(since.map((row) => row.id)).toEqual([...tied, last]);
    expect(Object.keys(since[0] ?? {})).not.toContain('argsPreview');
    expect((await repository.listInvocations(null, at(1), 1)).map((row) => row.id)).toEqual([
      tied[0],
    ]);
    const after = await repository.listInvocations({ at: at(2), id: tied[0] ?? '' }, at(0), 10);
    expect(after.map((row) => row.id)).toEqual([tied[1], last]);
    expect((await repository.listInvocations(null, null, 1000)).length).toBeGreaterThanOrEqual(4);
  });

  it('pages servers the same way and looks several up', async () => {
    const userId = uid('user');
    const first = await serverRow(prisma, userId, { createdAt: at(1) });
    const second = await serverRow(prisma, userId, { createdAt: at(2) });

    expect((await repository.listServers(null, at(1), 10)).map((row) => row.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(
      (await repository.listServers({ at: at(1), id: first.id }, null, 10)).map((row) => row.id),
    ).toEqual([second.id]);
    expect(await repository.findServers([first.id])).toEqual([
      { id: first.id, name: 'My server', urlHost: first.urlHost },
    ]);
    expect(await repository.findServers([])).toEqual([]);
  });
});
