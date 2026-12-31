import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
import { WorkspaceObjectRepository } from '../workspace-object.repository';

describe.skipIf(!specDatabaseUrl)('WorkspaceObjectRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: WorkspaceObjectRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new WorkspaceObjectRepository(prisma);
  });

  afterAll(async () => close());

  it('inserts once per connector and external id, then updates the same row', async () => {
    const connector = await makeConnector(prisma);
    const data = {
      connectorId: connector.id,
      userId: connector.userId,
      externalId: uid('ext'),
      type: 'ISSUE',
      provider: 'GITHUB',
      title: 'first',
      externalUpdatedAt: new Date('2026-01-02T03:04:05.006Z'),
    } as const;

    const first = await repository.upsert(connector.id, connector.userId, 'GITHUB', data);
    const second = await repository.upsert(connector.id, connector.userId, 'GITHUB', {
      ...data,
      title: 'second',
      content: 'body',
      metadata: { k: 1 },
    });

    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({
      title: 'second',
      content: 'body',
      metadata: { k: 1 },
      externalUpdatedAt: data.externalUpdatedAt,
    });
    expect(await repository.countByConnectorId(connector.id)).toBe(1);
  });

  it('pages newest first, scoped by user and type', async () => {
    const connector = await makeConnector(prisma);
    const old = await makeObject(prisma, connector, { externalUpdatedAt: ago(20_000) });
    const recent = await makeObject(prisma, connector, {
      type: 'FILE',
      externalUpdatedAt: ago(10_000),
    });
    const other = await makeObject(prisma, connector, {
      userId: uid('user'),
      externalUpdatedAt: new Date(),
    });
    const { id, userId } = { id: connector.id, userId: connector.userId };

    const page = await repository.findByConnectorId(id, userId, 1, 1);
    expect(page).toMatchObject({ total: 2, page: 1, pageSize: 1 });
    expect(page.data.map((o) => o.id)).toEqual([recent.id]);
    const typed = await repository.findByConnectorId(id, userId, 1, 10, 'ISSUE');
    expect(typed.data.map((o) => o.id)).toEqual([old.id]);
    const granted = await repository.findByConnectorIdForAuthorizedUser(id, 1, 10);
    expect(granted.data.map((o) => o.id)).toEqual([other.id, recent.id, old.id]);
    const all = await repository.findAllByUserId(userId, 2, 1);
    expect(all.total).toBe(2);
    expect(all.data.map((o) => o.id)).toEqual([old.id]);
  });

  it('searches title and content case-insensitively within the user', async () => {
    const connector = await makeConnector(prisma);
    const byTitle = await makeObject(prisma, connector, {
      title: 'Zebra report',
      externalUpdatedAt: ago(5000),
    });
    const byContent = await makeObject(prisma, connector, {
      type: 'FILE',
      content: 'a ZEBRA inside',
      externalUpdatedAt: new Date(),
    });
    await makeObject(prisma, await makeConnector(prisma), { title: 'zebra of another user' });
    const find = async (filters?: Parameters<WorkspaceObjectRepository['search']>[3]) =>
      (await repository.search(connector.userId, 'zebra', 10, filters)).map((o) => o.id);

    expect(await find()).toEqual([byContent.id, byTitle.id]);
    expect(await find({ types: ['FILE' as never], providers: ['GITHUB' as never] })).toEqual([
      byContent.id,
    ]);
    expect(await find({ types: [], providers: ['SLACK' as never] })).toEqual([]);
  });

  it('links objects, resolves only unresolved links and returns both sides', async () => {
    const connector = await makeConnector(prisma);
    const source = await makeObject(prisma, connector);
    const target = await makeObject(prisma, connector);
    const taken = await makeObject(prisma, connector);
    const ref = uid('ref');
    await repository.createLink(source.id, ref, 'PR');
    await repository.createLink(source.id, ref, 'PR', taken.id, 0.5);
    await repository.createLink(source.id, ref, 'OTHER');

    expect(await repository.resolveLinksByExternalRef(ref, ['PR'], target.id)).toBe(1);

    const read = await repository.findById(source.id, connector.userId);
    expect(read && 'sourceLinks' in read ? (read.sourceLinks as unknown[]).length : 0).toBe(3);
    const resolved = await repository.findByIdForAuthorizedUser(target.id);
    expect(resolved).toMatchObject({
      targetLinks: [{ externalRef: ref, confidence: 1 }],
      sourceLinks: [],
    });
    expect(await repository.findById(source.id, uid('user'))).toBeNull();

    await repository.deleteByConnectorId(connector.id);
    expect(await repository.countByConnectorId(connector.id)).toBe(0);
  });
});
