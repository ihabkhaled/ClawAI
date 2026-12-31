import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  articleContent,
  seedPublic,
  seedPublication,
  seedRevision,
} from '../../../../infrastructure/database/prisma/__tests__/support/publication-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

import { PublicationOwnerPageRepository } from '../publication-owner-page.repository';

describe.skipIf(!specDatabaseUrl)('PublicationOwnerPageRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: PublicationOwnerPageRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PublicationOwnerPageRepository(prisma);
  });

  afterAll(async () => close());

  it('hydrates a page in the asked order with derived titles and allowed actions', async () => {
    const owner = `owner-${randomUUID()}`;
    const draft = await seedPublication(prisma, { ownerId: owner });
    await seedRevision(prisma, draft.id, {
      title: 'Untitled draft',
      content: articleContent('# Named here\n\ntext'),
    });
    const live = await seedPublic(prisma, { ownerId: owner });

    const items = await repository.hydrate(owner, [live.id, draft.id, 'missing']);
    expect(items.map((item) => item.id)).toEqual([live.id, draft.id]);
    expect(items[0]).toMatchObject({ slug: live.slug, canPublish: false, canDelete: false });
    expect(items[1]).toMatchObject({ title: 'Named here', slug: null });
    expect(await repository.hydrate('other', [live.id])).toEqual([]);
    expect(await repository.hydrate(owner, [])).toEqual([]);
  });
});
