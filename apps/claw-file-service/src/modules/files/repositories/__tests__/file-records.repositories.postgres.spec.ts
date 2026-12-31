import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { TranscriptionPlatformCostRow } from '../../types/transcribe-chunk.types';
import { FileChunksRepository } from '../file-chunks.repository';
import { TranscriptionPlatformCostRepository } from '../transcription-platform-cost.repository';

describe.skipIf(!specDatabaseUrl)('file record repositories on PostgreSQL', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
  });

  afterAll(async () => prisma.onModuleDestroy());

  it('writes, orders and deletes chunks', async () => {
    const repository = new FileChunksRepository(prisma);
    const { id: fileId } = await prisma.orm.public.File.select('id').create({
      userId: randomUUID(),
      filename: 'a',
      mimeType: 'text/plain',
      sizeBytes: 1,
      storagePath: '/x',
    });

    expect(await repository.createMany([])).toBe(0);
    expect(
      await repository.createMany([
        { fileId, chunkIndex: 1, content: 'b' },
        { fileId, chunkIndex: 0, content: 'a' },
      ]),
    ).toBe(2);
    expect((await repository.findByFileId(fileId)).map((row) => row.content)).toEqual(['a', 'b']);
    expect(await repository.deleteByFileId(fileId)).toBe(2);
    expect(await repository.findByFileId(fileId)).toEqual([]);
  });

  it('sums billed calls per day and model, big costs included', async () => {
    const repository = new TranscriptionPlatformCostRepository(prisma);
    const model = randomUUID();
    const row = (costMicroUsd: bigint | null): TranscriptionPlatformCostRow =>
      ({
        surface: 's',
        provider: 'p',
        model,
        reason: 'r',
        durationSeconds: 10,
        costMicroUsd,
        estimated: false,
      }) as TranscriptionPlatformCostRow;
    const since = new Date(Date.now() - 1000);
    await repository.create(row(3_000_000_000n));
    await repository.create(row(5n));
    await repository.create(row(null));

    const [group, ...rest] = (await repository.summarizeSince(since)).filter(
      (entry) => entry.model === model,
    );
    expect(rest).toEqual([]);
    expect(group).toMatchObject({
      day: new Date().toISOString().slice(0, 10),
      calls: 3,
      unknownCostCalls: 1,
      audioSeconds: 30,
      estimated: false,
    });
    expect(BigInt(group?.costMicroUsd ?? 0)).toBe(3_000_000_005n);
    const later = await repository.summarizeSince(new Date(Date.now() + 60_000));
    expect(later.filter((entry) => entry.model === model)).toEqual([]);
  });
});
