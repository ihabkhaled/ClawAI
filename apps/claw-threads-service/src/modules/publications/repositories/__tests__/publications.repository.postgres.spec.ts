import type { Locale } from '@claw/shared-types';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  articleContent,
  PUBLIC_REVISION,
  seedPublic,
  seedPublication,
  seedRevision,
} from '../../../../infrastructure/database/prisma/__tests__/support/publication-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

import { PublicationsRepository } from '../publications.repository';

describe.skipIf(!specDatabaseUrl)('PublicationsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: PublicationsRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PublicationsRepository(prisma);
  });

  afterAll(async () => close());

  const safe = { approved: true, reasons: [] } as never;
  const revisionStatus = async (id: string): Promise<string | undefined> =>
    (await prisma.orm.public.ThreadPublicationRevision.where({ id }).first())?.reviewStatus;
  const edit = (markdown: string) => ({
    ...articleContent(markdown),
    idempotencyKey: randomUUID(),
    capMicroUsd: 1,
    correlationId: randomUUID(),
  });

  it('lists the owner’s Threads, naming placeholder rows from their newest article', async () => {
    const { id, ownerId } = await seedPublication(prisma);
    await seedRevision(prisma, id, {
      title: 'Untitled draft',
      content: articleContent('# Derived heading\n\ntext'),
    });
    await prisma.orm.public.ThreadPublicationChangeRequest.create({
      publicationId: id,
      suggestion: 's',
    });

    const listed = await repository.findOwnedPublications(ownerId);
    expect(listed).toMatchObject([{ id, title: 'Derived heading', pendingChangeRequests: 1 }]);
    expect(await repository.findOwnedPublications('nobody')).toEqual([]);
  });

  it('finds a generation by job and only for its owner', async () => {
    const generationJobId = randomUUID();
    const { id, ownerId, slug } = await seedPublication(prisma, { generationJobId });
    const orphan = randomUUID();
    await seedPublication(prisma, { generationJobId: orphan, ownerId: null });

    expect(await repository.findByGenerationJobId(generationJobId)).toEqual({ id, ownerId, slug });
    expect(await repository.findByGenerationJobId(orphan)).toBeNull();
    expect(await repository.findOwnedGeneration(id, ownerId)).toMatchObject({
      id,
      generationJobId,
      status: 'DRAFT',
    });
    expect(await repository.findOwnedGeneration(id, 'other')).toBeNull();
  });

  it('edits once per key, blocks a second edit under review, and can discard it', async () => {
    const { id, ownerId } = await seedPublic(prisma);
    const input = edit('# Edited\n\nnew');
    expect(await repository.createEditedRevision(id, 'other', input, safe)).toBeNull();
    const made = (await repository.createEditedRevision(id, ownerId, input, safe))!;

    expect(made).toMatchObject({ revision: 2, reviewStatus: 'PENDING', safetyApproved: true });
    expect(await repository.createEditedRevision(id, ownerId, input, safe)).toMatchObject({
      id: made.id,
      requestMatches: true,
    });
    expect(await repository.createEditedRevision(id, 'other', input, safe)).toBeNull();
    expect(await repository.findPendingRevisionReview(id, ownerId)).toBeNull();
    expect(await repository.attachRevalidationJob(id, 'other', made.id, 'job-1')).toBe(false);
    expect(await repository.attachRevalidationJob(id, ownerId, made.id, 'job-1')).toBe(true);
    expect(await repository.attachRevalidationJob(id, ownerId, made.id, 'job-1')).toBe(true);
    expect(await repository.attachRevalidationJob(id, ownerId, made.id, 'job-2')).toBe(false);
    expect(await repository.findPendingRevisionReview(id, ownerId)).toMatchObject({ id: made.id });
    expect(await repository.findOwnedRevisionReview(id, made.id, ownerId)).toMatchObject({
      reviewStatus: 'PENDING',
      revalidationJobId: 'job-1',
    });
    expect(await repository.findOwnedRevisionReview(id, made.id, 'other')).toBeNull();
    expect(await repository.createEditedRevision(id, ownerId, edit('again'), safe)).toMatchObject({
      editInProgress: true,
    });
    expect(await repository.discardUnadmittedRevision(id, ownerId, made.id)).toBe(false);

    const second = await seedRevision(prisma, id, { revision: 3 });
    expect(await repository.discardUnadmittedRevision(id, 'other', second)).toBe(false);
    expect(await repository.discardUnadmittedRevision(id, ownerId, second)).toBe(true);
    expect(await revisionStatus(second)).toBeUndefined();
  });

  it('offers the newest publishable draft and shows what was flagged', async () => {
    const { id, ownerId } = await seedPublication(prisma, { status: 'READY_FOR_REVIEW' });
    expect(await repository.hasPublishableRevision(id, ownerId)).toBe(false);
    await seedRevision(prisma, id, {
      ...PUBLIC_REVISION,
      reviewStatus: 'READY_FOR_REVIEW',
      judgeScore: 90,
      criticScore: 80,
      contentHash: 'good',
      content: { ...articleContent('good'), gapsDisclosed: true },
    });
    await seedRevision(prisma, id, { revision: 2, content: articleContent('flagged') });

    expect(await repository.hasPublishableRevision(id, ownerId)).toBe(true);
    expect(await repository.hasPublishableRevision(id, 'other')).toBe(false);
    expect(await repository.findLatestPublishableRevision(id, ownerId)).toMatchObject({
      markdown: 'good',
      contentHash: 'good',
      judgeScore: 90,
      criticScore: 80,
      gapsDisclosed: true,
    });
    expect(await repository.findLatestPublishableRevision(id, 'other')).toBeNull();
    expect(await repository.findLatestRevisionSafety(id, ownerId)).toMatchObject({
      blocked: true,
      markdown: 'flagged',
    });
    expect(await repository.findLatestRevisionSafety(id, 'other')).toBeNull();
  });

  it('exports the newest revision and deletes only an unpublished Thread of the owner', async () => {
    const { id, ownerId } = await seedPublication(prisma);
    await seedRevision(prisma, id);
    await seedRevision(prisma, id, {
      revision: 2,
      title: 'Second',
      content: articleContent('newest'),
    });

    expect(await repository.findOwnedExport(id, ownerId)).toMatchObject({ title: 'Second' });
    expect(await repository.findOwnedExport(id, 'other')).toBeNull();
    expect(await repository.deleteOwnedUnpublished(id, 'other')).toBe(false);
    expect(await repository.deleteOwnedUnpublished(id, ownerId)).toBe(true);
    const live = await seedPublic(prisma);
    expect(await repository.deleteOwnedUnpublished(live.id, live.ownerId)).toBe(false);
  });

  it('pages discoveries newest first after a cursor, in one language', async () => {
    const contentLocale = 'de' as Locale;
    const older = await seedPublic(prisma, { contentLocale, publishedAt: new Date('2030-01-01') });
    const newer = await seedPublic(prisma, { contentLocale, publishedAt: new Date('2030-01-02') });

    const first = await repository.findPublicDiscoveries(contentLocale, null, 1);
    expect(first.map((row) => row.slug)).toEqual([newer.slug]);
    const next = await repository.findPublicDiscoveries(
      contentLocale,
      { slug: newer.slug, publishedAt: new Date('2030-01-02') },
      10,
    );
    expect(next.map((row) => row.slug)).toContain(older.slug);
    expect(next.map((row) => row.slug)).not.toContain(newer.slug);
    expect(await repository.countPublicDiscoveries(contentLocale)).toBeGreaterThanOrEqual(2);
  });

  it('sums reactions of a public Thread with the viewer’s own', async () => {
    const { id, slug } = await seedPublic(prisma);
    await prisma.orm.public.ThreadPublicationReaction.createAndCount([
      { publicationId: id, userId: 'u1', value: 'LIKE' },
      { publicationId: id, userId: 'u2', value: 'DISLIKE' },
      { publicationId: id, userId: 'u3', value: 'LIKE' },
    ]);

    expect(await repository.findPublicReactionSummary(slug, 'u2')).toEqual({
      likes: 2,
      dislikes: 1,
      viewerReaction: 'DISLIKE',
    });
    expect(
      (await repository.findPublicReactionSummary(slug, undefined))?.viewerReaction,
    ).toBeNull();
    expect(await repository.findPublicReactionSummary('no-such-slug', 'u1')).toBeNull();
  });

  it('lets only the owner read and resolve a suggestion, once', async () => {
    const { id, ownerId } = await seedPublic(prisma);
    const request = await prisma.orm.public.ThreadPublicationChangeRequest.create({
      publicationId: id,
      requesterId: 'reader',
      suggestion: 'fix it',
    });
    const answer = { status: 'REJECTED' as const };

    expect(await repository.findOwnedChangeRequest(id, ownerId, request.id)).toMatchObject({
      suggestion: 'fix it',
      status: 'PENDING',
    });
    expect(await repository.findOwnedChangeRequest(id, 'other', request.id)).toBeNull();
    expect(await repository.resolveOwnedChangeRequest(id, 'other', request.id, answer, null)).toBe(
      false,
    );
    expect(await repository.resolveOwnedChangeRequest(id, ownerId, request.id, answer, null)).toBe(
      true,
    );
    expect(await repository.resolveOwnedChangeRequest(id, ownerId, request.id, answer, null)).toBe(
      false,
    );
  });

  it('records a report on a visible comment and moderates it once', async () => {
    const { id, slug } = await seedPublic(prisma);
    const comment = await prisma.orm.public.ThreadPublicationComment.create({
      publicationId: id,
      content: 'rude',
    });
    const report = { commentId: comment.id, reason: 'ABUSE' as const, details: 'why' };

    expect(await repository.createPublicReport('no-such-slug', 'r', report)).toBeNull();
    expect(
      await repository.createPublicReport(slug, 'r', { ...report, commentId: 'missing' }),
    ).toBeNull();
    const made = (await repository.createPublicReport(slug, 'r', report))!;
    expect(made.status).toBe('OPEN');
    await prisma.orm.public.ThreadPublicationReport.where({ id: made.id }).updateAndCount({
      createdAt: new Date('1970-01-01'),
    });
    expect((await repository.findOpenModerationReports(1))[0]).toMatchObject({
      id: made.id,
      commentId: comment.id,
      details: 'why',
    });

    const moderate = (): Promise<boolean> =>
      repository.resolveModerationReport(made.id, 'mod', 'RESOLVED' as never, true);
    expect(await moderate()).toBe(true);
    expect(await moderate()).toBe(false);
    expect(
      await prisma.orm.public.ThreadPublicationReport.where({ id: made.id }).first(),
    ).toMatchObject({ status: 'RESOLVED', moderatedBy: 'mod' });
    expect(
      (await prisma.orm.public.ThreadPublicationComment.where({ id: comment.id }).first())?.status,
    ).toBe('HIDDEN');
  });
});
