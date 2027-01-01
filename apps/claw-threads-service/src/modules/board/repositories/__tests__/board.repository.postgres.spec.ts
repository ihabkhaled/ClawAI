import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedPublic } from '../../../../infrastructure/database/prisma/__tests__/support/publication-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

import { BoardRepository } from '../board.repository';

describe.skipIf(!specDatabaseUrl)('BoardRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: BoardRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new BoardRepository(prisma);
  });

  afterAll(async () => close());

  it('lists indexed visible Threads of one language with the viewer’s reaction', async () => {
    const contentLocale = `l${randomUUID().slice(0, 6)}`;
    const made = await seedPublic(prisma, { contentLocale });
    await prisma.orm.public.ThreadPublicationSearchDoc.create({
      publicationId: made.id,
      slug: made.slug,
      contentLocale,
      publicationType: 'article',
      title: 'Listed',
      excerpt: 'e',
      titleNorm: 'listed',
      bodyNorm: 'body',
      publishedAt: new Date('2026-01-01'),
    });
    await prisma.orm.public.ThreadPublicationReaction.create({
      publicationId: made.id,
      userId: 'viewer',
      value: 'LIKE',
    });
    const params = { q: '', lang: contentLocale, type: 'all', sort: 'newest', page: 1, limit: 5 };

    const rows = await repository.list({ ...params, userId: 'viewer' } as never);
    expect(rows).toMatchObject([
      { slug: made.slug, title: 'Listed', ownerId: made.ownerId, viewerReaction: 'LIKE' },
    ]);
    expect(
      (await repository.list({ ...params, userId: null } as never))[0]?.viewerReaction,
    ).toBeNull();
    expect(await repository.count(params as never)).toBe(1);
  });
});
