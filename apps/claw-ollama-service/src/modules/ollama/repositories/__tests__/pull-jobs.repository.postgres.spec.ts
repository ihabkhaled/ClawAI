import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PullJobStatus, RuntimeType } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { PullJobsRepository } from '../pull-jobs.repository';

describe.skipIf(!specDatabaseUrl)('PullJobsRepository on PostgreSQL', () => {
  let repository: PullJobsRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new PullJobsRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const start = (modelName: string): ReturnType<PullJobsRepository['create']> =>
    repository.create({ modelName, runtime: RuntimeType.OLLAMA });

  it('stores a job with its defaults and reads it back', async () => {
    const job = await start(`model-${randomUUID()}`);

    expect(job).toMatchObject({ status: PullJobStatus.PENDING, progress: null, retryAttempts: 0 });
    expect(await repository.findById(job.id)).toEqual(job);
    expect(await repository.findById('missing')).toBeNull();
  });

  it('counts each attempt and stamps a resume', async () => {
    const { id } = await start(`model-${randomUUID()}`);

    await repository.incrementRetryAttempts(id);
    await repository.incrementRetryAttempts(id);
    await repository.incrementInstallAttempts(id);
    await repository.markResumed(id);

    const job = await repository.findById(id);
    expect(job).toMatchObject({ retryAttempts: 2, installAttempts: 1 });
    expect(job?.resumedAt).toBeInstanceOf(Date);
  });

  it('finds the newest job of a model and only a running one as active', async () => {
    const modelName = `model-${randomUUID()}`;
    const older = await start(modelName);
    const newer = await start(modelName);
    await repository.update(newer.id, { status: PullJobStatus.COMPLETED, progress: 100 });

    expect((await repository.findLatestByModelName(modelName))?.id).toBe(newer.id);
    expect((await repository.findActiveByModelName(modelName))?.id).toBe(older.id);
    expect(
      (await repository.findByModelAndStatus(modelName, PullJobStatus.COMPLETED))?.progress,
    ).toBe(100);
    const resumable = (await repository.findAllResumable()).map((job) => job.id);
    expect(resumable).toContain(older.id);
    expect(resumable).not.toContain(newer.id);
  });

  it('lists the most recent jobs up to the limit', async () => {
    await start(`model-${randomUUID()}`);
    await start(`model-${randomUUID()}`);

    expect(await repository.findRecent(1)).toHaveLength(1);
  });

  it('deletes the older jobs of one model, then all of them', async () => {
    const modelName = `model-${randomUUID()}`;
    await start(modelName);
    const keep = await start(modelName);

    expect(await repository.deleteOlderByModelName(modelName, keep.id)).toBe(1);
    expect(await repository.deleteByModelName(modelName)).toBe(1);
    expect(await repository.findLatestByModelName(modelName)).toBeNull();
  });

  it('refuses to change a job that does not exist', async () => {
    await expect(repository.update('missing', { progress: 1 })).rejects.toThrow('PullJob');
    await expect(repository.incrementRetryAttempts('missing')).rejects.toThrow('PullJob');
  });
});
