import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  seedPublic,
  seedPublication,
} from '../../../../infrastructure/database/prisma/__tests__/support/publication-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

import { PublicationViewsRepository } from '../publication-views.repository';

describe.skipIf(!specDatabaseUrl)('PublicationViewsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: PublicationViewsRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PublicationViewsRepository(prisma);
  });

  afterAll(async () => close());

  const past = new Date('2000-01-01');

  it('counts a view once per window and a reader once ever, only for a public Thread', async () => {
    const { slug } = await seedPublic(prisma);
    const view = (viewerHash: string, readerHash: string | null, windowStart = past) =>
      repository.recordView({ slug, viewerHash, readerHash, windowStart });

    expect(await view('v1', 'r1')).toEqual({ viewCount: 1, readerCount: 1 });
    expect(await view('v1', 'r1')).toEqual({ viewCount: 1, readerCount: 1 });
    expect(await view('v2', null)).toEqual({ viewCount: 2, readerCount: 1 });
    expect(await view('v1', 'r1', new Date('2999-01-01'))).toEqual({
      viewCount: 3,
      readerCount: 1,
    });
    expect(await repository.readCounts(slug)).toEqual({ viewCount: 3, readerCount: 1 });

    const draft = await seedPublication(prisma);
    expect(
      await repository.recordView({
        slug: draft.slug,
        viewerHash: 'v',
        readerHash: null,
        windowStart: past,
      }),
    ).toBeNull();
    expect(await repository.readCounts(draft.slug)).toBeNull();
  });

  it('purges only view rows older than the cutoff', async () => {
    const { id } = await seedPublic(prisma);
    await prisma.orm.public.ThreadPublicationView.createAndCount([
      { publicationId: id, viewerHash: 'old', createdAt: new Date('1970-01-01') },
      { publicationId: id, viewerHash: 'new' },
    ]);

    expect(await repository.purgeViewsBefore(new Date('1971-01-01'))).toBeGreaterThanOrEqual(1);
    const left = await prisma.orm.public.ThreadPublicationView.where({ publicationId: id }).all();
    expect(left.map((row) => row.viewerHash)).toEqual(['new']);
  });
});
