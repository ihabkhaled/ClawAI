import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { seedAsset, seedClip, seedJob } from '../../../__tests__/support/highlight-rows';
import { HighlightResultWipeRepository } from '../highlight-result-wipe.repository';

describe.skipIf(!specDatabaseUrl)('HighlightResultWipeRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightResultWipeRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightResultWipeRepository(prisma);
  });

  afterAll(async () => close());

  // This file's jobs ended in 1985, so the table-wide due list holds only them.
  const now = new Date('1985-06-01T00:00:00Z');
  const past = new Date('1985-01-01T00:00:00Z');
  const job = (overrides: Record<string, unknown> = {}): Promise<string> =>
    seedJob(prisma, {
      status: 'COMPLETED',
      finishedAt: past,
      clipsExpireAt: past,
      contextBrief: { topic: 'brief' },
      ...overrides,
    });

  it('lists ended, unwiped jobs past their download time', async () => {
    const due = await job();
    const later = await job({ clipsExpireAt: new Date('1986-01-01') });
    const undated = await job({ clipsExpireAt: null });
    const wiped = await job({ resultsWipedAt: now });
    const running = await job({ status: 'RUNNING' });

    const without = await repository.findDue({ now, clipsEndedBefore: null } as never, [], 50);
    expect(without).toContain(due);
    for (const id of [later, undated, wiped, running]) expect(without).not.toContain(id);
    const withOld = await repository.findDue({ now, clipsEndedBefore: now } as never, [due], 50);
    expect(withOld).toContain(undated);
    expect(withOld).not.toContain(due);
  });

  it('blanks the generated text, ends waiting uploads and keeps the rows', async () => {
    const jobId = await job();
    const { clipId, candidateId, renditionId } = await seedClip(prisma, jobId);
    const publication = (status: 'QUEUED' | 'UPLOADING', leaseExpiresAt: Date | null) =>
      prisma.orm.public.HighlightPublication.create({
        jobId,
        clipId,
        renditionId,
        userId: 'user-1',
        idempotencyKey: randomUUID(),
        title: 't',
        description: 'd',
        tags: 'x',
        language: 'en',
        visibility: 'PRIVATE',
        madeForKids: false,
        paidPromotion: false,
        syntheticMedia: false,
        status,
        leaseExpiresAt,
      });
    const queued = await publication('QUEUED', null);
    const sending = await publication('UPLOADING', new Date('1990-01-01'));
    await prisma.orm.public.HighlightTranscriptSegment.create({
      jobId,
      seq: 1,
      startMs: 0,
      endMs: 1,
      text: 'spoken',
    });
    await prisma.orm.public.HighlightWorkUnit.create({
      jobId,
      stage: 'TRANSCRIBE',
      unitKey: 'u',
      input: { a: 1 },
      result: 'r',
    });

    expect(await repository.scrub(jobId, now)).toBe(true);

    expect(await prisma.orm.public.HighlightJob.where({ id: jobId }).first()).toMatchObject({
      contextBrief: null,
    });
    expect(await prisma.orm.public.HighlightClip.where({ id: clipId }).first()).toMatchObject({
      status: 'EXPIRED',
      title: '',
      description: '',
      tags: '',
    });
    expect(
      await prisma.orm.public.HighlightRendition.where({ id: renditionId }).first(),
    ).toMatchObject({ status: 'EXPIRED', spec: null });
    expect(
      await prisma.orm.public.HighlightCandidate.where({ id: candidateId }).first(),
    ).toMatchObject({ reason: '', evidence: [], details: null });
    expect(
      await prisma.orm.public.HighlightPublication.where({ id: queued.id }).first(),
    ).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_RESULTS_EXPIRED',
      generation: queued.generation + 1,
      title: '',
    });
    expect(
      await prisma.orm.public.HighlightPublication.where({ id: sending.id }).first(),
    ).toMatchObject({ status: 'UPLOADING', title: '' });
    expect(await prisma.orm.public.HighlightTranscriptSegment.where({ jobId }).all()).toEqual([]);
    expect(await prisma.orm.public.HighlightWorkUnit.where({ jobId }).first()).toMatchObject({
      input: {},
      result: null,
    });
  });

  it('refuses a job that is not ended, and marks files and the wipe once', async () => {
    expect(await repository.scrub(await job({ status: 'DELETING' }), now)).toBe(false);
    const jobId = await job();
    const video = await seedAsset(prisma, jobId, 'CLIP_VIDEO');
    await seedAsset(prisma, jobId, 'SOURCE');

    expect((await repository.listResultFiles(jobId)).map((file) => file.id)).toEqual([video]);
    await repository.markFileDeleted(video, now);
    expect(await repository.listResultFiles(jobId)).toEqual([]);
    await repository.markWiped(jobId, now);
    await repository.markWiped(jobId, new Date());
    const row = await prisma.orm.public.HighlightJob.where({ id: jobId }).first();
    expect(row?.resultsWipedAt).toEqual(now);
    expect(await repository.scrub(jobId, now)).toBe(false);
  });
});
