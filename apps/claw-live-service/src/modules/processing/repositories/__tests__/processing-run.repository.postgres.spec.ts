import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  seedRun,
  seedSession,
  seedStream,
} from '../../../../infrastructure/database/prisma/__tests__/support/live-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ProcessingRunRepository } from '../processing-run.repository';

describe.skipIf(!specDatabaseUrl)('ProcessingRunRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: ProcessingRunRepository;
  let close: () => Promise<void>;
  let streamId: string;

  beforeAll(async () => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new ProcessingRunRepository(prisma);
    streamId = await seedStream(prisma, { title: 'Runs' });
  });

  afterAll(async () => close());

  const read = (runId: string) => prisma.orm.public.LiveProcessingRun.where({ id: runId }).first();

  it('creates a pending run under a unique active key and reads it with its stream', async () => {
    const key = `key:${randomUUID()}`;
    const run = await repository.createRun(streamId, key, 'AUDIO', 2);

    expect(run).toMatchObject({ status: 'PENDING', activeKey: key, pipelineVersion: 2 });
    expect((await repository.findByActiveKey(key))?.id).toBe(run.id);
    await expect(repository.createRun(streamId, key, 'AUDIO', 2)).rejects.toThrow();
    expect((await repository.findRunWithStream(run.id))?.stream.title).toBe('Runs');
    expect(await repository.findRunWithStream('missing')).toBeNull();
    expect((await repository.findStream(streamId))?.id).toBe(streamId);
  });

  it('records the capturing session and refuses a run that is gone', async () => {
    const runId = await seedRun(prisma, streamId);
    await repository.setCaptureSession(runId, 'session-1');

    expect((await read(runId))?.captureSessionId).toBe('session-1');
    await expect(repository.setCaptureSession('missing', 's')).rejects.toThrow('LiveProcessingRun');
  });

  it('counts viewers and tells whether anyone may be billed', async () => {
    const runId = await seedRun(prisma, streamId, { status: 'ACTIVE' });
    await seedSession(prisma, streamId, { runId, state: 'ACTIVE', accruedMediaSeconds: 30 });
    await seedSession(prisma, streamId, { runId, state: 'CREDITS_REQUIRED' });
    await seedSession(prisma, streamId, { runId, state: 'DETACHED' });

    expect(await repository.countAttachedViewers(runId)).toBeGreaterThanOrEqual(1);
    expect(await repository.countRunningRuns()).toBeGreaterThanOrEqual(1);
    expect(await repository.hasBillableSession(runId)).toBe(true);
    expect(await repository.hasBillableSession(runId, 30)).toBe(true);
    expect(await repository.hasBillableSession(runId, 31)).toBe(false);
  });

  it('stops a live run and frees its key, and leaves an ended one', async () => {
    const live = await seedRun(prisma, streamId, {
      status: 'DELAYED',
      activeKey: `key:${randomUUID()}`,
    });
    const ended = await seedRun(prisma, streamId, { status: 'ENDED' });

    expect(await repository.markStopping(live)).toBe(1);
    expect(await repository.markStopping(ended)).toBe(0);
    expect(await read(live)).toMatchObject({ status: 'STOPPING', activeKey: null });
  });

  it('stops only old runs that no open session holds', async () => {
    const old = { status: 'ACTIVE', createdAt: new Date('2001-01-01') };
    const abandoned = await seedRun(prisma, streamId, old);
    const held = await seedRun(prisma, streamId, old);
    await seedSession(prisma, streamId, { runId: held, state: 'ACTIVE' });
    await seedSession(prisma, streamId, { runId: abandoned, state: 'DETACHED' });

    expect(await repository.stopViewerless(new Date('2002-01-01'))).toBe(1);
    expect((await read(abandoned))?.status).toBe('STOPPING');
    expect((await read(held))?.status).toBe('ACTIVE');
  });

  it('claims the oldest free run once, fencing it, and releases it on shutdown', async () => {
    const owner = `replica-${randomUUID()}`;
    const oldest = await seedRun(prisma, streamId, {
      createdAt: new Date('1999-01-01'),
      workingSince: new Date(),
    });

    expect(await repository.claimNext(owner)).toEqual({ id: oldest, generation: 1 });
    expect(await read(oldest)).toMatchObject({ leaseOwner: owner, workingSince: null });
    expect((await repository.claimNext(`${owner}-2`))?.id).not.toBe(oldest);
    await repository.releaseLeases(owner);
    expect((await read(oldest))?.leaseExpiresAt).toEqual(new Date(0));
    await repository.releaseLeases(`${owner}-2`);
    await repository.markStopping(oldest);
    await prisma.orm.public.LiveProcessingRun.where({ id: oldest }).updateAndCount({
      status: 'STOPPED',
    });
  });

  it('writes each provider cost once and sums the window', async () => {
    const since = new Date('2095-01-01');
    const before = await repository.providerCostSince(since);
    const idempotencyKey = randomUUID();
    const cost = { idempotencyKey, stage: 'STT', provider: 'p', model: 'm', succeeded: true };
    const input = { ...cost, costMicroUsd: 70 } as Parameters<
      ProcessingRunRepository['recordProviderCosts']
    >[0][number];
    await repository.recordProviderCosts([input, input]);

    const rows = await prisma.orm.public.LiveProviderCost.where({ idempotencyKey }).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ costMicroUsd: 70n, units: 0, latencyMs: null });
    expect(before).toBe(0);
    expect(await repository.providerCostSince(new Date('2000-01-01'))).toBeGreaterThanOrEqual(70);
  });
});
