import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ImageGenerationRepository } from '../image-generation.repository';

const LONG_AGO = new Date('1990-01-01T00:00:00Z');
const CUTOFF = new Date('1990-06-01T00:00:00Z');

describe.skipIf(!specDatabaseUrl)('ImageGenerationRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: ImageGenerationRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new ImageGenerationRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const make = async (userId: string = randomUUID()): Promise<string> =>
    (await repository.create({ userId, prompt: 'p', provider: 'x', model: 'm' })).id;

  it('records the hold on a running job and shows it to the stale recovery only', async () => {
    const id = await make();
    await repository.recordPaygReservation(id, 'hold-1');
    expect(await repository.findById(id)).not.toHaveProperty('paygReservationId');
    await prisma.orm.public.ImageGeneration.where({ id }).updateAndCount({ updatedAt: LONG_AGO });

    const stale = await repository.findStaleActive(CUTOFF, 10);
    expect(stale.find((row) => row.id === id)).toMatchObject({
      paygReservationId: 'hold-1',
      status: 'QUEUED',
    });
    const failure = { errorCode: 'STALE', errorMessage: 'quiet' };
    expect(await repository.timeOutIfStale(id, CUTOFF, failure)).toMatchObject({
      status: 'TIMED_OUT',
      errorCode: 'STALE',
    });
    expect(await repository.timeOutIfStale(id, CUTOFF, failure)).toBeNull();
    await repository.recordPaygReservation(id, 'late');
    const row = await prisma.orm.public.ImageGeneration.where({ id })
      .select('paygReservationId')
      .first();
    expect(row?.paygReservationId).toBe('hold-1');
  });

  it('lets a cancel win over a later status write', async () => {
    const id = await make();
    expect(await repository.findStatus(id)).toBe('QUEUED');
    expect(await repository.cancelIfActive(id)).toMatchObject({ status: 'CANCELLED' });
    expect(await repository.cancelIfActive(id)).toBeNull();
    expect(await repository.updateStatus(id, 'COMPLETED', { latencyMs: 1 })).toBeNull();
    expect(await repository.findStatus(id)).toBe('CANCELLED');
    expect(await repository.findStatus('missing')).toBeNull();
    const other = await make();
    expect(await repository.updateStatus(other, 'FAILED', { errorCode: 'E' })).toMatchObject({
      status: 'FAILED',
      errorCode: 'E',
      assets: [],
    });
  });

  it('counts, pages and deletes an asset', async () => {
    const userId = randomUUID();
    const first = await make(userId);
    const second = await make(userId);
    await prisma.orm.public.ImageGeneration.where({ id: first }).updateAndCount({
      createdAt: LONG_AGO,
    });
    const asset = await prisma.orm.public.ImageGenerationAsset.create({
      generationId: second,
      storageKey: 'k',
      url: 'u',
      downloadUrl: 'u',
      mimeType: 'image/png',
    });

    expect(await repository.countByUserId(userId)).toBe(2);
    expect((await repository.findByUserId(userId, 1, 1))[0]?.assets).toHaveLength(1);
    expect((await repository.findByUserId(userId, 2, 1)).map((row) => row.id)).toEqual([first]);
    await repository.deleteAsset(asset.id);
    expect((await repository.findById(second))?.assets).toEqual([]);
  });
});
