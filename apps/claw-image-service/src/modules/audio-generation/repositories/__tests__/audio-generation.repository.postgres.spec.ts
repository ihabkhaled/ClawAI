import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { CreateAudioGenerationData } from '../../types/audio-generation.types';
import { AudioGenerationRepository } from '../audio-generation.repository';

const LONG_AGO = new Date('1990-01-01T00:00:00Z');
const CUTOFF = new Date('1990-06-01T00:00:00Z');

const data = (userId: string = randomUUID()): CreateAudioGenerationData => ({
  userId,
  kind: 'SPEECH',
  prompt: 'p',
  provider: 'x',
  model: 'm',
  speed: 1.25,
  format: 'mp3',
});

describe.skipIf(!specDatabaseUrl)('AudioGenerationRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: AudioGenerationRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new AudioGenerationRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const make = async (): Promise<string> => (await repository.create(data())).id;

  it('runs a job to completion with its asset and who answered', async () => {
    const id = await make();
    expect(await repository.markRunning(id)).toBe(true);
    expect(await repository.markRunning(id)).toBe(false);
    await repository.setReservation(id, 'res');
    await repository.addOutputAsset({
      generationId: id,
      storageKey: 'k',
      mimeType: 'audio/mpeg',
      sizeBytes: 9,
      durationSeconds: null,
    });
    const answered = { provider: 'p', model: 'm2', voice: 'v' };
    expect(await repository.complete(id, 900, answered)).toBe(true);
    expect(await repository.complete(id, 900, answered)).toBe(false);

    const row = await repository.findById(id);
    expect(row).toMatchObject({
      status: 'COMPLETED',
      speed: 1.25,
      instrumental: false,
      latencyMs: 900,
      paygReservationId: null,
      answeredProvider: 'p',
      answeredModel: 'm2',
      answeredVoice: 'v',
    });
    expect(row?.assets).toMatchObject([
      { downloadUrl: '/api/v1/files/download/k', durationSeconds: null },
    ]);
    await expect(repository.setReservation('missing', 'r')).rejects.toThrow('AudioGeneration');
  });

  it('fails or cancels only an active job and links a message for the owner', async () => {
    const userId = randomUUID();
    const { id } = await repository.create(data(userId));
    expect(await repository.fail(id, 'FAILED', 'E', 'bad')).toBe(true);
    expect(await repository.fail(id, 'FAILED', 'E', 'bad')).toBe(false);
    expect(await repository.cancelIfActive(id)).toBe(false);
    expect(await repository.isCancelled(id)).toBe(false);
    const cancelled = await make();
    expect(await repository.cancelIfActive(cancelled)).toBe(true);
    expect(await repository.isCancelled(cancelled)).toBe(true);
    expect(await repository.linkAssistantMessage(id, randomUUID(), 'm')).toBe(0);
    expect(await repository.linkAssistantMessage(id, userId, 'm')).toBe(1);
  });

  it('hands a job over to its successor, or nothing at all', async () => {
    const userId = randomUUID();
    const old = await repository.create(data(userId));
    const next = await repository.createSuccessor(old.id, data(userId));

    expect((await repository.findById(old.id))?.supersededById).toBe(next.id);
    await expect(repository.createSuccessor('missing', data(userId))).rejects.toThrow(
      'AudioGeneration',
    );
    const { total } = await prisma.orm.public.AudioGeneration.where({ userId }).aggregate(
      (agg) => ({ total: agg.count() }),
    );
    expect(total).toBe(2);
  });

  it('times out only quiet active jobs', async () => {
    const quiet = await make();
    const fresh = await make();
    await repository.setReservation(quiet, 'held');
    await prisma.orm.public.AudioGeneration.where({ id: quiet }).updateAndCount({
      updatedAt: LONG_AGO,
    });

    const stale = await repository.findStale(CUTOFF);
    expect(stale).toContainEqual({ id: quiet, paygReservationId: 'held' });
    expect(stale.map((row) => row.id)).not.toContain(fresh);
    const failure = { errorCode: 'STALE', errorMessage: 'quiet' };
    expect(await repository.timeOutIfStale(fresh, CUTOFF, failure)).toBe(false);
    expect(await repository.timeOutIfStale(quiet, CUTOFF, failure)).toBe(true);
    expect(await repository.findById(quiet)).toMatchObject({ status: 'TIMED_OUT' });
  });
});
