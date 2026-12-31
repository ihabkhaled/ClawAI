import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedPublic } from '../../../../infrastructure/database/prisma/__tests__/support/publication-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

import { CommentRateRepository } from '../comment-rate.repository';

describe.skipIf(!specDatabaseUrl)('CommentRateRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: CommentRateRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new CommentRateRepository(prisma);
  });

  afterAll(async () => close());

  it('counts one author’s comments since a moment', async () => {
    const { id } = await seedPublic(prisma);
    const authorId = randomUUID();
    const comment = (author: string, createdAt: Date): Promise<unknown> =>
      prisma.orm.public.ThreadPublicationComment.create({
        publicationId: id,
        authorId: author,
        content: 'c',
        createdAt,
      });
    await comment(authorId, new Date('2026-01-02'));
    await comment(authorId, new Date('2025-01-01'));
    await comment('someone-else', new Date('2026-01-02'));

    expect(await repository.countSince(authorId, new Date('2026-01-01'))).toBe(1);
  });
});
