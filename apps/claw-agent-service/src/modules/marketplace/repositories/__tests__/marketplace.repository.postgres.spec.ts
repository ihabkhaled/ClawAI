import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { MarketplaceRepository } from '../marketplace.repository';

describe.skipIf(!specDatabaseUrl)('MarketplaceRepository on PostgreSQL', () => {
  let repository: MarketplaceRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new MarketplaceRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const listing = (publisherUserId: string, name: string, over: Record<string, unknown> = {}) =>
    repository.createListing({
      publisherUserId,
      name,
      dsl: { steps: [] },
      signaturePublicKey: 'key',
      signature: 'sig',
      status: 'PUBLISHED',
      ...over,
    });

  it('publishes by installs then age and searches literally', async () => {
    const tag = randomUUID();
    const quiet = await listing(randomUUID(), `${tag} quiet`);
    const popular = await listing(randomUUID(), `popular`, {
      description: `${tag} described`,
      installs: 5,
    });
    await listing(randomUUID(), `${tag} draft`, { status: 'DRAFT' });

    const page = await repository.listPublishedListings({ page: 1, pageSize: 10, search: tag });
    expect(page.total).toBe(2);
    expect(page.data.map((row) => row.id)).toEqual([popular.id, quiet.id]);
    const none = await repository.listPublishedListings({
      page: 1,
      pageSize: 10,
      search: `${tag}_quiet`,
    });
    expect(none.total).toBe(0);
    const all = await repository.listPublishedListings({ page: 1, pageSize: 1 });
    expect(all.total).toBeGreaterThanOrEqual(2);
  });

  it('counts installs and records one install per user', async () => {
    const userId = randomUUID();
    const { id } = await listing(randomUUID(), 'x');

    await repository.incrementInstalls(id);
    await repository.incrementInstalls(id);
    expect((await repository.findListingById(id))?.installs).toBe(2);
    await repository.recordInstall(id, userId, null);
    await repository.recordInstall(id, userId, 'recipe-2');
    const installs = await prisma.orm.public.MarketplaceInstall.where({ userId }).all();
    expect(installs).toHaveLength(1);
    expect(installs[0]).toMatchObject({ listingId: id, recipeId: 'recipe-2' });
    await expect(repository.incrementInstalls(randomUUID())).rejects.toThrow('MarketplaceListing');
  });

  it('lists a publisher’s listings and lets only the publisher change their status', async () => {
    const publisher = randomUUID();
    const old = await listing(publisher, 'old', { createdAt: at(-DAY_MS), status: 'DRAFT' });
    const fresh = await listing(publisher, 'fresh');

    const mine = await repository.listForPublisher(publisher, 1, 10);
    expect(mine.total).toBe(2);
    expect(mine.data.map((row) => row.id)).toEqual([fresh.id, old.id]);
    expect(await repository.setListingStatus(fresh.id, randomUUID(), 'HIDDEN')).toBeNull();
    expect((await repository.findListingById(fresh.id))?.status).toBe('PUBLISHED');
    expect((await repository.setListingStatus(fresh.id, publisher, 'HIDDEN'))?.status).toBe(
      'HIDDEN',
    );
  });
});
