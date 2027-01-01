import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { accountHash } from '../../../../common/utilities/account-lock.utility';
import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { CreatePublishedArtifactData } from '../../types/artifact.types';
import { PublishedArtifactsRepository } from '../published-artifacts.repository';

describe.skipIf(!specDatabaseUrl)('PublishedArtifactsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: PublishedArtifactsRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new PublishedArtifactsRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const data = (userId: string): CreatePublishedArtifactData => ({
    publicId: randomUUID(),
    userId,
    title: 't',
    filename: 'p.html',
    mimeType: 'text/html',
    content: '<p/>',
    sizeBytes: 4,
    sha256: 'h',
  });

  it('publishes without returning the body and lists only the owner pages', async () => {
    const userId = randomUUID();
    const input = data(userId);
    const first = await repository.create(input);
    const second = await repository.create(data(userId));

    expect(first).not.toHaveProperty('content');
    expect((await repository.findByPublicId(input.publicId))?.content).toBe('<p/>');
    expect((await repository.findByUser(userId, 1, 10)).map((row) => row.id)).toEqual([
      second?.id,
      first?.id,
    ]);
    expect(await repository.findByUser(userId, 2, 1)).toMatchObject([{ id: first?.id }]);
    expect(await repository.countByUser(userId)).toBe(2);
    expect(await repository.deleteOwned(first?.id ?? '', randomUUID())).toBe(0);
    expect(await repository.deleteOwned(first?.id ?? '', userId)).toBe(1);
  });

  it('removes an account pages in batches and publishes nothing once it is deleted', async () => {
    const userId = randomUUID();
    for (let at = 0; at < 3; at += 1) {
      await repository.create(data(userId));
    }
    expect(await repository.deleteByUser(userId, 2)).toBe(2);
    expect(await repository.deleteByUser(userId, 2)).toBe(1);
    expect(await repository.deleteByUser(userId, 2)).toBe(0);

    await prisma.orm.public.DeletedAccount.create({
      accountHash: accountHash(userId),
      userId,
      eventId: 'e',
      deletedAt: new Date(),
    });
    expect(await repository.create(data(userId))).toBeNull();
  });
});
