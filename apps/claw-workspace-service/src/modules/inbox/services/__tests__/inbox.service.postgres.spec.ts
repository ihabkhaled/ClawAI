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
import { InboxService } from '../inbox.service';

describe.skipIf(!specDatabaseUrl)('InboxService on PostgreSQL', () => {
  let prisma: PrismaService;
  let service: InboxService;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    service = new InboxService(prisma);
  });

  afterAll(async () => close());

  it('pages newest first with a cursor, including rows that share a time', async () => {
    const connector = await makeConnector(prisma);
    const userId = connector.userId;
    const same = ago(60_000);
    const a = await makeObject(prisma, connector, { externalUpdatedAt: same, content: 'body' });
    const b = await makeObject(prisma, connector, { externalUpdatedAt: same });
    const newest = await makeObject(prisma, connector, { externalUpdatedAt: ago(1000) });
    await makeObject(prisma, connector, { externalUpdatedAt: ago(400 * 86_400_000) });

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 5; i += 1) {
      const page = await service.list({ userId, limit: 1, cursor });
      seen.push(...page.items.map((item) => item.id));
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
    }

    expect(seen).toEqual([newest.id, ...[a.id, b.id].sort().reverse()]);
    expect((await service.list({ userId, limit: 25, cursor: 'rubbish' })).totalCount).toBe(3);
    expect((await service.list({ userId: uid('user'), limit: 25 })).items).toEqual([]);
  });

  it('filters by provider, type, date range and metadata flag', async () => {
    const connector = await makeConnector(prisma);
    const userId = connector.userId;
    const flagged = await makeObject(prisma, connector, {
      externalUpdatedAt: ago(10_000),
      metadata: { needsAttention: true },
    });
    const suggested = await makeObject(prisma, connector, {
      type: 'FILE',
      provider: 'SLACK',
      externalUpdatedAt: ago(5000),
      metadata: { hasSuggestion: true },
    });
    type Filter = Partial<Parameters<InboxService['list']>[0]>;
    const ids = async (filter: Filter) =>
      (await service.list({ userId, limit: 25, ...filter })).items.map((item) => item.id);

    expect(await ids({ needsAttention: true })).toEqual([flagged.id]);
    expect(await ids({ hasSuggestion: true, needsAttention: true })).toEqual([suggested.id]);
    expect(await ids({ providers: ['SLACK' as never] })).toEqual([suggested.id]);
    expect(await ids({ types: ['ISSUE' as never], providers: [] })).toEqual([flagged.id]);
    expect(await ids({ dateTo: ago(8000), types: [] })).toEqual([flagged.id]);
    expect(await ids({ dateFrom: ago(8000) })).toEqual([suggested.id]);
  });

  it('toggles the attention flag only for the owner and keeps other metadata', async () => {
    const connector = await makeConnector(prisma);
    const object = await makeObject(prisma, connector, { metadata: { other: 1 } });

    expect(await service.setNeedsAttention(uid('user'), object.id, true)).toEqual({
      updated: false,
    });
    expect(await service.setNeedsAttention(connector.userId, object.id, true)).toEqual({
      updated: true,
    });
    expect(
      (await prisma.orm.public.WorkspaceObject.where({ id: object.id }).first())?.metadata,
    ).toEqual({ other: 1, needsAttention: true });
  });
});
