import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  articleContent,
  seedPublication,
  seedRevision,
} from '../../../../infrastructure/database/prisma/__tests__/support/publication-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

import { PublicationSafetyRepository } from '../publication-safety.repository';

describe.skipIf(!specDatabaseUrl)('PublicationSafetyRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: PublicationSafetyRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PublicationSafetyRepository(prisma);
  });

  afterAll(async () => close());

  const consent = (letter: string) => ({
    kind: 'EMAIL' as const,
    hash: letter.repeat(64),
    consentedAt: new Date().toISOString(),
  });
  const resolved = (baseRevisionId: string) => ({
    idempotencyKey: randomUUID(),
    baseRevisionId,
    consents: [consent('a')],
    content: articleContent('# Fixed\n\nbody'),
    judgeScore: 90,
    criticScore: 90,
  });

  it('turns a blocked newest revision into an approved one, once per key', async () => {
    const { id, ownerId } = await seedPublication(prisma);
    const stale = await seedRevision(prisma, id, { reviewStatus: 'READY_FOR_REVIEW' });
    const base = await seedRevision(prisma, id, { revision: 2 });

    expect(await repository.findResolvableRevision(id, ownerId)).toMatchObject({
      id: base,
      safetyApproved: false,
      judgeScore: null,
    });
    expect(await repository.findResolvableRevision(id, 'other')).toBeNull();
    expect(await repository.createResolvedRevision(id, ownerId, resolved(stale))).toBeNull();
    const input = resolved(base);
    const made = (await repository.createResolvedRevision(id, ownerId, input))!;
    expect(await repository.createResolvedRevision(id, ownerId, input)).toEqual(made);
    await repository.addConsents(id, ownerId, [consent('a'), consent('b')]);
    await repository.addConsents(id, ownerId, []);

    expect([...(await repository.findConsentHashes(id, ownerId))]).toEqual([
      'a'.repeat(64),
      'b'.repeat(64),
    ]);
    expect(await repository.findConsentHashes(id, 'other')).toEqual(new Set());
    const rows = await prisma.orm.public.ThreadPublicationRevision.where({ publicationId: id })
      .orderBy((row) => row.revision.asc())
      .all();
    expect(rows.map((row) => [row.revision, row.reviewStatus])).toEqual([
      [1, 'STALE'],
      [2, 'PENDING'],
      [3, 'READY_FOR_REVIEW'],
    ]);
    expect((await prisma.orm.public.ThreadPublication.where({ id }).first())?.status).toBe(
      'READY_FOR_REVIEW',
    );
  });
});
