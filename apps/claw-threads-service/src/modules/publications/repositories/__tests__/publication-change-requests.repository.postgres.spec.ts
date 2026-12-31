import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedPublication } from '../../../../infrastructure/database/prisma/__tests__/support/publication-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

import { PublicationChangeRequestsRepository } from '../publication-change-requests.repository';

describe.skipIf(!specDatabaseUrl)('PublicationChangeRequestsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: PublicationChangeRequestsRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PublicationChangeRequestsRepository(prisma);
  });

  afterAll(async () => close());

  it('lists a Thread’s suggestions newest first, for its owner only', async () => {
    const { id, ownerId } = await seedPublication(prisma);
    for (const [suggestion, createdAt] of [
      ['older', new Date('2026-01-01')],
      ['newer', new Date('2026-01-02')],
    ] as const) {
      await prisma.orm.public.ThreadPublicationChangeRequest.create({
        publicationId: id,
        requesterId: 'reader',
        suggestion,
        createdAt,
      });
    }

    const listed = await repository.findForOwner(id, ownerId);
    expect(listed?.map((row) => row.suggestion)).toEqual(['newer', 'older']);
    expect(await repository.findForOwner(id, 'other')).toBeNull();
  });
});
