import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PullJobPhase, PullJobStatus } from '../../../../common/enums';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { catalogRow } from '../../../catalog/repositories/__tests__/support/catalog-row.helper';
import { CatalogRepository } from '../../../catalog/repositories/catalog.repository';
import { PullJobsRepository } from '../pull-jobs.repository';

describe.skipIf(!specDatabaseUrl)('PullJobsRepository on PostgreSQL', () => {
  let repository: PullJobsRepository;
  let catalog: CatalogRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new PullJobsRepository(database.prisma);
    catalog = new CatalogRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const newModel = async (): Promise<string> => (await catalog.createImported(catalogRow())).id;
  const start = (modelId: string): ReturnType<PullJobsRepository['create']> =>
    repository.create({ modelId, totalBytes: 8_000_000_000n, totalFiles: 2 });

  it('stores a queued job with its defaults', async () => {
    const job = await start(await newModel());

    expect(job).toMatchObject({
      status: PullJobStatus.PENDING,
      phase: PullJobPhase.QUEUED,
      totalBytes: 8_000_000_000n,
      downloadedBytes: 0n,
      completedFiles: 0,
      initiatedByUser: null,
    });
    expect(await repository.findById(job.id)).toEqual(job);
    expect(await repository.findById('missing')).toBeNull();
  });

  it('finds the newest unfinished job of a model and every resumable one', async () => {
    const modelId = await newModel();
    const older = await start(modelId);
    const newer = await start(modelId);
    expect((await repository.findActiveForModel(modelId))?.id).toBe(newer.id);

    await repository.updateStatus(newer.id, PullJobStatus.COMPLETED);

    expect((await repository.findActiveForModel(modelId))?.id).toBe(older.id);
    const resumable = (await repository.findAllResumable()).map((job) => job.id);
    expect(resumable).toContain(older.id);
    expect(resumable).not.toContain(newer.id);
    await repository.updateStatus(older.id, PullJobStatus.CANCELLED);
    expect(await repository.findActiveForModel(modelId)).toBeNull();
  });

  it('lists newest first by model and status, counting past the limit', async () => {
    const modelId = await newModel();
    const older = await start(modelId);
    const newer = await start(modelId);
    await repository.updateStatus(older.id, PullJobStatus.FAILED);

    const limited = await repository.list({ modelId, limit: 1 });
    expect(limited.total).toBe(2);
    expect(limited.rows.map((job) => job.id)).toEqual([newer.id]);
    const failed = await repository.list({ modelId, status: PullJobStatus.FAILED });
    expect(failed.rows.map((job) => job.id)).toEqual([older.id]);
    expect((await repository.list({ modelId: '' })).total).toBeGreaterThanOrEqual(2);
  });

  it('writes a status with its reason and clears it on the next one', async () => {
    const { id } = await start(await newModel());
    const completedAt = new Date('2026-02-03T04:05:06.000Z');

    await repository.updateStatus(id, PullJobStatus.FAILED, {
      phase: PullJobPhase.DONE,
      reasonCode: 'NETWORK',
      errorMessage: 'reset',
      completedAt,
    });
    expect(await repository.findById(id)).toMatchObject({
      phase: PullJobPhase.DONE,
      reasonCode: 'NETWORK',
      errorMessage: 'reset',
      completedAt,
    });

    await repository.updateStatus(id, PullJobStatus.RUNNING);
    expect(await repository.findById(id)).toMatchObject({
      status: PullJobStatus.RUNNING,
      phase: PullJobPhase.DONE,
      reasonCode: null,
      errorMessage: null,
      completedAt: null,
    });
  });

  it('tracks phase, progress, attempts and a resume', async () => {
    const { id } = await start(await newModel());

    await repository.updatePhase(id, PullJobPhase.INSTALLING, 'verify');
    expect((await repository.findById(id))?.installStep).toBe('verify');
    await repository.updatePhase(id, PullJobPhase.FINALIZING);
    await repository.updateProgress(id, {
      downloadedBytes: 6_000_000_000n,
      completedFiles: 1,
      currentFile: 'part-2.gguf',
    });
    await repository.incrementRetryAttempts(id);
    await repository.incrementRetryAttempts(id);
    await repository.incrementInstallAttempts(id);
    await repository.markResumed(id);

    const job = await repository.findById(id);
    expect(job).toMatchObject({
      phase: PullJobPhase.FINALIZING,
      installStep: null,
      downloadedBytes: 6_000_000_000n,
      completedFiles: 1,
      currentFile: 'part-2.gguf',
      retryAttempts: 2,
      installAttempts: 1,
    });
    expect(job?.lastProgressAt).toBeInstanceOf(Date);
    expect(job?.resumedAt).toBeInstanceOf(Date);
  });

  it('deletes a job once and refuses to change a missing one', async () => {
    const { id } = await start(await newModel());

    await repository.deleteById(id);

    expect(await repository.findById(id)).toBeNull();
    await expect(repository.deleteById(id)).rejects.toThrow('PullJob');
    await expect(repository.updateStatus(id, PullJobStatus.FAILED)).rejects.toThrow('PullJob');
    await expect(repository.updatePhase(id, PullJobPhase.DONE)).rejects.toThrow('PullJob');
    await expect(
      repository.updateProgress(id, { downloadedBytes: 1n, completedFiles: 0, currentFile: null }),
    ).rejects.toThrow('PullJob');
    await expect(repository.incrementRetryAttempts(id)).rejects.toThrow('PullJob');
    await expect(repository.incrementInstallAttempts(id)).rejects.toThrow('PullJob');
    await expect(repository.markResumed(id)).rejects.toThrow('PullJob');
  });
});
