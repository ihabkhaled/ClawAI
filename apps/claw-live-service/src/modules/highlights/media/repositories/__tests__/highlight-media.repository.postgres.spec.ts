import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { seedJob } from '../../../__tests__/support/highlight-rows';
import { HighlightMediaRepository } from '../highlight-media.repository';

describe.skipIf(!specDatabaseUrl)('HighlightMediaRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightMediaRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightMediaRepository(prisma);
  });

  afterAll(async () => close());

  const asset = (jobId: string, name: string, kind: 'SOURCE' | 'AUDIO' = 'SOURCE') => ({
    jobId,
    kind,
    relativePath: `${jobId}/${name}`,
    bytes: 4_000_000_000n,
    sha256: 'x',
    producerStage: 'ACQUIRE' as const,
  });

  it('reserves disk under one lock and sums the live assets per job', async () => {
    const jobId = await seedJob(prisma, { status: 'RUNNING' });
    await repository.setReservation(jobId, 9_000_000_000n);

    expect(await repository.reservedBytes(jobId)).toBe(9_000_000_000n);
    expect(await repository.reservedBytes('missing')).toBe(0n);
    expect(await repository.reservations()).toContainEqual({
      jobId,
      reservedBytes: 9_000_000_000n,
    });
    const found = await repository.withDiskLock(async (tx) => ({
      exists: await repository.jobExists(jobId, tx),
      made: await repository.createAsset(tx as never, asset(jobId, 'a') as never),
    }));
    expect(found.exists).toBe(true);
    await repository.withDiskLock((tx) =>
      repository.createAsset(tx as never, asset(jobId, 'b', 'AUDIO') as never),
    );
    expect(await repository.assetBytesByJob()).toContainEqual({ jobId, bytes: 8_000_000_000n });
  });

  it('finds, replaces and deletes a job’s assets', async () => {
    const jobId = await seedJob(prisma);
    const made = await prisma.transaction(async (tx) => {
      const first = await repository.createAsset(tx, asset(jobId, 'b') as never);
      await repository.createAsset(tx, asset(jobId, 'a', 'AUDIO') as never);
      return first;
    });

    const live = await repository.liveAssets(jobId, ['SOURCE', 'AUDIO']);
    expect(live.map((row) => row.relativePath)).toEqual([`${jobId}/a`, `${jobId}/b`]);
    await repository.markDeleted(jobId, [made.id], new Date());
    expect(await repository.newestAsset(jobId, 'SOURCE')).toBeNull();
    const replaced = await prisma.transaction(async (tx) => {
      const found = await repository.findByPath(tx, `${jobId}/b`);
      return repository.replaceAsset(tx, found!.id, {
        ...asset(jobId, 'b'),
        sha256: 'y',
      } as never);
    });
    expect(replaced).toMatchObject({ sha256: 'y', deletedAt: null });
    expect((await repository.newestAsset(jobId, 'SOURCE'))?.id).toBe(made.id);
    await repository.markDeleted(jobId, null, new Date());
    expect(await repository.liveAssets(jobId, ['SOURCE', 'AUDIO'])).toEqual([]);
    await expect(
      prisma.transaction((tx) =>
        repository.replaceAsset(tx, 'missing', asset(jobId, 'z') as never),
      ),
    ).rejects.toThrow('HighlightAsset');
  });

  it('keeps one row per signal bucket', async () => {
    const jobId = await seedJob(prisma);
    const save = (loud: number): Promise<void> =>
      prisma.transaction((tx) => repository.saveSignalBucket(tx, jobId, 0, { loud } as never));
    await save(1);
    await save(2);

    const rows = await prisma.orm.public.HighlightSignalBucket.where({ jobId }).all();
    expect(rows.map((row) => row.data)).toEqual([{ loud: 2 }]);
  });
});
