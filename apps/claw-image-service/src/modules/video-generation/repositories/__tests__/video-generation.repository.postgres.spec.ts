import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { CreateVideoGenerationData } from '../../types/video-generation.types';
import { VideoGenerationRepository } from '../video-generation.repository';

const LONG_AGO = new Date('1990-01-01T00:00:00Z');
const CUTOFF = new Date('1990-06-01T00:00:00Z');

const data = (userId: string = randomUUID()): CreateVideoGenerationData => ({
  userId,
  prompt: 'p',
  provider: 'x',
  model: 'm',
  durationSeconds: 4,
  aspectRatio: '16:9',
  isAutoMode: false,
});

describe.skipIf(!specDatabaseUrl)('VideoGenerationRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: VideoGenerationRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new VideoGenerationRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const make = async (): Promise<string> => (await repository.create(data())).id;
  const age = (id: string): PromiseLike<number> =>
    prisma.orm.public.VideoGeneration.where({ id }).updateAndCount({ updatedAt: LONG_AGO });
  const read = async (id: string): ReturnType<VideoGenerationRepository['findById']> =>
    repository.findById(id);

  it('stores a job, moves it forward and attaches only output assets', async () => {
    const id = await make();
    expect(await read(id)).toMatchObject({ status: 'QUEUED', assets: [] });
    expect(await repository.markStarting(id)).toBe(true);
    expect(await repository.markStarting(id)).toBe(false);
    await repository.setReservation(id, 'res');
    await repository.setOperation(id, 'op-1');
    expect(await repository.advance(id, 'FINALIZING')).toBe(true);
    await repository.addOutputAsset({
      generationId: id,
      storageKey: 'k1',
      mimeType: 'video/mp4',
      sizeBytes: 3,
      durationSeconds: 4,
    });
    await prisma.orm.public.VideoGenerationAsset.create({
      generationId: id,
      storageKey: 'ref',
      url: 'u',
      downloadUrl: 'u',
      mimeType: 'image/png',
      role: 'REFERENCE',
    });
    expect(await repository.complete(id, 1500)).toBe(true);

    const row = await read(id);
    expect(row).toMatchObject({
      status: 'COMPLETED',
      latencyMs: 1500,
      providerOperationId: 'op-1',
      paygReservationId: null,
    });
    expect(row?.assets.map((asset) => [asset.storageKey, asset.downloadUrl])).toEqual([
      ['k1', '/api/v1/files/download/k1'],
    ]);
    expect(await repository.complete(id, 1)).toBe(false);
    expect(await repository.fail(id, 'FAILED', 'c', 'm')).toBe(false);
    expect(await repository.advance(id, 'GENERATING')).toBe(false);
    await repository.setOperation(id, 'late');
    await repository.touch(id);
    expect(await read(id)).toMatchObject({ status: 'COMPLETED', providerOperationId: 'op-1' });
    await expect(repository.setReservation('missing', 'r')).rejects.toThrow('VideoGeneration');
  });

  it('fails or cancels only an active job', async () => {
    const failed = await make();
    expect(await repository.fail(failed, 'TIMED_OUT', 'SLOW', 'too slow')).toBe(true);
    expect(await read(failed)).toMatchObject({ status: 'TIMED_OUT', errorCode: 'SLOW' });
    const cancelled = await make();
    expect(await repository.isCancelled(cancelled)).toBe(false);
    expect(await repository.cancelIfActive(cancelled)).toBe(true);
    expect(await repository.cancelIfActive(cancelled)).toBe(false);
    expect(await repository.isCancelled(cancelled)).toBe(true);
    expect(await repository.isCancelled('missing')).toBe(false);
  });

  it('hands a job over to its successor in one transaction', async () => {
    const userId = randomUUID();
    const old = await repository.create(data(userId));
    const next = await repository.createSuccessor(old.id, data(userId));

    expect((await read(old.id))?.supersededById).toBe(next.id);
    expect(next.assets).toEqual([]);
    const orphan = data(userId);
    await expect(repository.createSuccessor('missing', orphan)).rejects.toThrow('VideoGeneration');
    const { total } = await prisma.orm.public.VideoGeneration.where({ userId }).aggregate(
      (agg) => ({ total: agg.count() }),
    );
    expect(total).toBe(2);
  });

  it('links a message only for the owner', async () => {
    const userId = randomUUID();
    const { id } = await repository.create(data(userId));

    expect(await repository.linkAssistantMessage(id, randomUUID(), 'm')).toBe(0);
    expect(await repository.linkAssistantMessage(id, userId, 'm')).toBe(1);
    expect((await read(id))?.assistantMessageId).toBe('m');
  });

  it('times out, resumes and claims only quiet active jobs', async () => {
    const resumable = await make();
    await repository.setOperation(resumable, 'veo/1');
    const omni = await make();
    await repository.setOperation(omni, 'omni:1');
    const fresh = await make();
    await age(resumable);
    await age(omni);

    const stale = (await repository.findStale(CUTOFF)).map((row) => row.id);
    expect(stale).toEqual(expect.arrayContaining([resumable, omni]));
    expect(stale).not.toContain(fresh);
    const found = (await repository.findResumable(CUTOFF)).map((row) => row.id);
    expect(found).toContain(resumable);
    expect(found).not.toContain(omni);
    expect(await repository.claim(resumable, CUTOFF)).toBe(true);
    expect(await repository.claim(resumable, CUTOFF)).toBe(false);
    const failure = { errorCode: 'STALE', errorMessage: 'quiet' };
    expect(await repository.timeOutIfStale(fresh, CUTOFF, failure)).toBe(false);
    expect(await repository.timeOutIfStale(omni, CUTOFF, failure)).toBe(true);
    expect(await read(omni)).toMatchObject({ status: 'TIMED_OUT', errorCode: 'STALE' });
    await age(resumable);
    await repository.touch(resumable);
    expect((await read(resumable))?.updatedAt.getTime()).toBeGreaterThan(CUTOFF.getTime());
  });
});
