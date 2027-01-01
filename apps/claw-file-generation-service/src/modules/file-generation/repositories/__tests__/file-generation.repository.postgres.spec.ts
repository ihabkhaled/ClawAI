import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { FileGenerationRepository } from '../file-generation.repository';

type CreateInput = Parameters<FileGenerationRepository['create']>[0];

describe.skipIf(!specDatabaseUrl)('FileGenerationRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: FileGenerationRepository;

  const newJob = (overrides: Partial<CreateInput> = {}, events: Record<string, boolean>[] = []) =>
    repository.create(
      {
        userId: randomUUID(),
        prompt: 'prompt',
        content: 'secret content',
        format: 'DOCX',
        kind: 'DOCUMENT',
        provider: 'GEMINI',
        model: 'flash',
        ...overrides,
      },
      events,
    );

  const jobs = () => prisma.orm.public.FileGeneration;
  const read = (id: string) => repository.findById(id);
  const touchedAt = (id: string, updatedAt: Date) =>
    jobs().where({ id }).updateFirst({ updatedAt });

  const newAsset = (generationId: string, expiresAt?: Date) =>
    repository.createAsset({
      generationId,
      storageKey: `key-${randomUUID()}`,
      url: 'http://old',
      downloadUrl: 'http://old',
      mimeType: 'text/plain',
      sizeBytes: 3,
      expiresAt,
    });

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new FileGenerationRepository(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  it('stores a job as QUEUED, with its JSON options, and reads it back', async () => {
    const created = await newJob({ renderOptions: { parts: [1, 2] }, filename: 'a.docx' });
    const found = await read(created.id);

    expect(found).toMatchObject({
      status: 'QUEUED',
      renderOptions: { parts: [1, 2] },
      filename: 'a.docx',
      lossNotes: [],
      errorParams: null,
      assets: [],
    });
    expect(found?.createdAt).toBeInstanceOf(Date);
    expect(await read(randomUUID())).toBeNull();
  });

  it('lists only the owner jobs, newest first, without content, page by page', async () => {
    const userId = randomUUID();
    const first = await newJob({ userId });
    const second = await newJob({ userId });
    await newJob();
    await jobs()
      .where({ id: first.id })
      .updateFirst({ createdAt: new Date('2020-01-01T00:00:00Z') });

    const page = await repository.findByUserId(userId, 1, 1);

    expect(page.map((row) => row.id)).toEqual([second.id]);
    expect(page[0]).not.toHaveProperty('content');
    expect(page[0]).not.toHaveProperty('renderOptions');
    expect((await repository.findByUserId(userId, 2, 1)).map((row) => row.id)).toEqual([first.id]);
    expect(await repository.countByUserId(userId)).toBe(2);
    expect(await repository.countActiveByUser(userId)).toBe(2);
  });

  it('lets one attempt claim a job, move it and give it back', async () => {
    const job = await newJob();
    const startedAt = new Date('2026-01-02T03:04:05.000Z');
    const other = new Date('2026-01-02T03:04:06.000Z');

    expect(await repository.claim(job.id, startedAt)).toBe(true);
    expect(await repository.claim(job.id, other)).toBe(false);
    expect(await repository.transitionAttempt(job.id, other, 'CONVERTING')).toBe(false);
    expect(await repository.releaseAttempt(job.id, other)).toBe(false);
    expect(await repository.releaseAttempt(job.id, startedAt)).toBe(true);
    expect(await read(job.id)).toMatchObject({ status: 'QUEUED', startedAt: null });

    await repository.claim(job.id, startedAt);
    const extra = { errorParams: { limit: 2 }, lossNotes: ['fonts'], latencyMs: 12 };
    expect(await repository.transitionAttempt(job.id, startedAt, 'FAILED', extra)).toBe(true);
    expect(await read(job.id)).toMatchObject({ status: 'FAILED', startedAt, ...extra });
    expect(await repository.transitionAttempt(job.id, startedAt, 'COMPLETED')).toBe(false);
    expect(await repository.countActiveByUser(job.userId)).toBe(0);
  });

  it('requeues a finished job, clearing its outcome and writing the retry events', async () => {
    const job = await newJob();
    const startedAt = new Date();
    await repository.claim(job.id, startedAt);
    await repository.transitionAttempt(job.id, startedAt, 'FAILED', {
      errorCode: 'BOOM',
      errorParams: { a: 1 },
      resultInfo: { notes: [] },
      lossNotes: ['x'],
      completedAt: startedAt,
    });

    expect(await repository.requeue(job.id, ['COMPLETED'], [{ retried: true }])).toBe(false);
    expect(await repository.countFlaggedEvents(job.id, 'retried')).toBe(0);
    expect(await repository.requeue(job.id, ['FAILED'], [{ retried: true }])).toBe(true);

    expect(await read(job.id)).toMatchObject({
      status: 'QUEUED',
      errorCode: null,
      errorParams: null,
      resultInfo: null,
      lossNotes: [],
      startedAt: null,
      completedAt: null,
    });
    expect(await repository.countFlaggedEvents(job.id, 'retried')).toBe(1);
  });

  it('picks the queued job of those kinds that has waited longest', async () => {
    const newer = await newJob({ kind: 'PROJECT' });
    const older = await newJob({ kind: 'PROJECT' });
    await touchedAt(newer.id, new Date('1991-01-01T00:00:00Z'));
    await touchedAt(older.id, new Date('1990-01-01T00:00:00Z'));

    expect(await repository.findNextQueued(['PROJECT'])).toEqual({ id: older.id, kind: 'PROJECT' });
    await repository.claim(older.id, new Date());
    expect((await repository.findNextQueued(['PROJECT']))?.id).toBe(newer.id);
    await repository.claim(newer.id, new Date());
  });

  it('finds and moves only jobs still stale in those statuses and kinds', async () => {
    const stale = await newJob({ kind: 'VISUAL' });
    const fresh = await newJob({ kind: 'VISUAL' });
    const before = new Date('1985-01-01T00:00:00Z');
    await touchedAt(stale.id, new Date('1980-01-01T00:00:00Z'));

    expect(await repository.findStaleIds(['QUEUED'], before, 100, ['VISUAL'])).toEqual([stale.id]);
    expect(await repository.findStaleIds(['QUEUED'], before, 100)).toContain(stale.id);
    expect(await repository.findStaleIds(['FAILED'], before, 100, ['VISUAL'])).toEqual([]);

    const data = { status: 'TIMED_OUT' as const, errorCode: 'STALE' };
    expect(await repository.transitionStale(fresh.id, ['QUEUED'], before, data)).toBe(false);
    expect(await repository.transitionStale(stale.id, ['QUEUED'], before, data)).toBe(true);
    expect(await read(stale.id)).toMatchObject(data);
    expect((await read(fresh.id))?.status).toBe('QUEUED');
  });

  it('keeps reservations and their state on the events, oldest first', async () => {
    const job = await newJob();
    await repository.createEvent({
      generationId: job.id,
      status: 'QUEUED',
      payloadJson: { reservationId: 'first', pending: true, turnedAway: true },
    });
    await repository.createEvent({
      generationId: job.id,
      status: 'QUEUED',
      payloadJson: { reservationId: 'second', pending: true, delivered: true },
    });

    expect(await repository.hasReservation(job.id, 'second')).toBe(true);
    expect(await repository.hasReservation(job.id, 'third')).toBe(false);
    expect(await repository.findPendingReservations(job.id)).toMatchObject([
      { reservationId: 'first', delivered: false, turnedAway: true },
      { reservationId: 'second', delivered: true, turnedAway: false },
    ]);
  });

  it('names each unsettled finished job once, up to the limit', async () => {
    const flag = `flag-${randomUUID()}`;
    const finished = await newJob({}, [{ [flag]: true }, { [flag]: true }]);
    const other = await newJob({}, [{ [flag]: true }]);
    const running = await newJob({}, [{ [flag]: true }]);
    await jobs()
      .where((job) => job.id.in([finished.id, other.id]))
      .updateAndCount({ status: 'COMPLETED' });

    const ids = await repository.findUnsettledGenerationIds(10, flag);

    expect([...ids].sort()).toEqual([finished.id, other.id].sort());
    expect(ids).not.toContain(running.id);
    expect(await repository.findUnsettledGenerationIds(1, flag)).toHaveLength(1);
  });

  it('stores, finds, rewrites and deletes an asset', async () => {
    const job = await newJob();
    const asset = await newAsset(job.id);

    expect((await read(job.id))?.assets).toMatchObject([{ id: asset.id, sizeBytes: 3 }]);
    expect(await repository.setAssetUrls(asset.id, 'http://new')).toMatchObject({
      url: 'http://new',
      downloadUrl: 'http://new',
    });
    expect((await repository.findAsset(job.id, asset.id))?.url).toBe('http://new');
    expect(await repository.findAsset(randomUUID(), asset.id)).toBeNull();
    await repository.deleteAsset(asset.id);
    expect(await repository.findAsset(job.id, asset.id)).toBeNull();
    await expect(repository.setAssetUrls(asset.id, 'x')).rejects.toThrow();
  });

  it('returns due assets oldest first until they are marked expired', async () => {
    const job = await newJob();
    const later = await newAsset(job.id, new Date('1972-01-01T00:00:00Z'));
    const sooner = await newAsset(job.id, new Date('1971-01-01T00:00:00Z'));
    const future = await newAsset(job.id, new Date('2999-01-01T00:00:00Z'));
    const now = new Date('1973-01-01T00:00:00Z');

    const due = await repository.findExpiredAssets(now, 10);
    expect(due.map((row) => row.id)).toEqual([sooner.id, later.id]);
    expect(due.map((row) => row.id)).not.toContain(future.id);

    await repository.markAssetExpired(sooner.id, now);
    expect((await repository.findExpiredAssets(now, 10)).map((row) => row.id)).toEqual([later.id]);
    expect((await repository.findAsset(job.id, sooner.id))?.expiredAt).toEqual(now);
    await expect(repository.markAssetExpired(randomUUID(), now)).rejects.toThrow();
  });
});
