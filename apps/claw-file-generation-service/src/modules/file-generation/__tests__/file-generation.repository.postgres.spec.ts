// The reservation queries against a REAL PostgreSQL: they read JSON paths, which no fake can prove. Runs only when
// FILE_GENERATION_PG_URL names a THROWAWAY database with every migration of this service applied (never prod or dev).
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaDatabase, type PrismaDatabase } from '../../../generated/prisma/client';
import { FileGenerationRepository } from '../repositories/file-generation.repository';

const URL = process.env['FILE_GENERATION_PG_URL'] ?? process.env['CLAW_SPEC_DATABASE_URL'];

describe.skipIf(URL === undefined)('reservations of a job on a real PostgreSQL', () => {
  let prisma: PrismaDatabase;
  let repository: FileGenerationRepository;

  const newJob = async (userId: string, events: object[] = []) =>
    repository.create(
      {
        userId,
        prompt: 'p',
        content: 'c',
        format: 'DOCX',
        kind: 'TRANSLATION',
        provider: 'GEMINI',
        model: 'flash',
      },
      events as never,
    );

  beforeAll(() => {
    prisma = createPrismaDatabase(URL ?? '');
    repository = new FileGenerationRepository(prisma as never);
  });

  afterAll(async () => {
    await prisma.close();
  });

  it('finds a job by its reservation, for its owner only', async () => {
    const [user, reservationId] = [randomUUID(), randomUUID()];
    const job = await newJob(user, [{ format: 'DOCX' }, { reservationId, pending: true }]);

    expect((await repository.findByReservation(user, reservationId))?.id).toBe(job.id);
    expect(await repository.findByReservation(randomUUID(), reservationId)).toBeNull();
    expect(await repository.findByReservation(user, 'other')).toBeNull();
  });

  it('reads what the newest hold was reserved as', async () => {
    const bare = await newJob(randomUUID(), [{ format: 'DOCX' }]);
    const old = await newJob(randomUUID(), [{ reservationId: 'r1', pending: true }]);
    const job = await newJob(randomUUID(), [
      { reservationId: 'r2', pending: true, feature: 'FILE_TRANSFORM' },
    ]);

    expect(await repository.findReservationFeature(bare.id)).toBeNull();
    expect(await repository.findReservationFeature(old.id)).toEqual({ feature: undefined });
    expect(await repository.findReservationFeature(job.id)).toEqual({ feature: 'FILE_TRANSFORM' });
    expect(await repository.findPendingReservations(job.id)).toMatchObject([
      { reservationId: 'r2', feature: 'FILE_TRANSFORM', delivered: false },
    ]);
  });

  it('keeps a token hold on the log until it is settled', async () => {
    const job = await newJob(randomUUID());
    const usage = {
      userId: 'u',
      inputTokens: 1,
      outputTokens: 2,
      provider: 'GEMINI',
      model: 'flash',
      estimatedTokens: 9,
      settledReservationIds: undefined,
    };
    const eventId = await repository.openTokenHold(job.id, { tokenHold: 'h1', tokensOpen: true });
    await repository.updateEventPayload(eventId, { tokenHold: 'h1', tokensOpen: true, usage });

    const { settledReservationIds: _, ...kept } = usage;
    expect(await repository.findOpenTokenHolds(job.id)).toEqual([
      { eventId, payload: { tokenHold: 'h1', tokensOpen: true, usage: kept } },
    ]);
    expect(await repository.findUnsettledGenerationIds(1000, 'tokensOpen')).not.toContain(job.id);

    await prisma.orm.public.FileGeneration.where({ id: job.id }).updateFirst({ status: 'FAILED' });
    expect(await repository.findUnsettledGenerationIds(1000, 'tokensOpen')).toContain(job.id);
    expect(await repository.findUnsettledGenerationIds(1000)).not.toContain(job.id);

    await repository.updateEventPayload(eventId, { tokenHold: 'h1', tokensOpen: false });
    expect(await repository.findOpenTokenHolds(job.id)).toEqual([]);
  });
});
