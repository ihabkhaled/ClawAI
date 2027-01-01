import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';

import { HighlightUploadCheckRepository } from '../highlight-upload-check.repository';

describe.skipIf(!specDatabaseUrl)('HighlightUploadCheckRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightUploadCheckRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightUploadCheckRepository(prisma);
  });

  afterAll(async () => close());

  // Queued in 1960, ahead of every other check of the shared database.
  const queue = async (at = new Date('1960-01-01T00:00:00Z')): Promise<string> => {
    const row = await prisma.orm.public.HighlightUpload.create({
      userId: 'user-check',
      extension: 'mp4',
      sizeBytes: 5_000_000_000n,
      chunkBytes: 1,
      totalChunks: 1,
      received: new Uint8Array([1]),
      status: 'VALIDATING',
      checkQueuedAt: at,
      checkMaxSeconds: 60,
      checkMaxHeight: 720,
      checkMaxBytes: 6_000_000_000n,
    });
    return row.id;
  };
  const read = (id: string) => prisma.orm.public.HighlightUpload.where({ id }).first();

  it('hands a queued check to one worker, renews it and records a pass', async () => {
    const id = await queue();
    const claim = (await repository.claimNext('worker-a', 60_000))!;
    expect(claim).toMatchObject({
      id,
      sizeBytes: 5_000_000_000n,
      maxBytes: 6_000_000_000n,
      generation: 1,
      attempts: 1,
      queuedAt: new Date('1960-01-01T00:00:00Z'),
    });
    expect((await repository.claimNext('worker-b', 60_000))?.id).not.toBe(id);
    expect(await repository.renew(claim, 'worker-b', 60_000)).toBe(false);
    expect(await repository.renew(claim, 'worker-a', 60_000)).toBe(true);
    const facts = { durationMs: 1000, width: null, height: 720, sha256: 'abc' };
    expect(await repository.pass(claim, 'worker-a', facts as never)).toBe(true);
    expect(await read(id)).toMatchObject({
      status: 'READY',
      width: null,
      height: 720,
      sha256: 'abc',
      checkLeaseOwner: null,
    });
    expect(await repository.refuse(claim, 'worker-a', 'HIGHLIGHT_UPLOAD_INFECTED' as never)).toBe(
      false,
    );
  });

  it('gives a check back for later, and refuses for good', async () => {
    const id = await queue(new Date('1959-01-01T00:00:00Z'));
    const claim = (await repository.claimNext('worker-a', 60_000))!;
    expect(claim.id).toBe(id);
    expect(await repository.retryLater(claim, 'worker-a', 3_600_000)).toBe(true);
    expect((await repository.claimNext('worker-a', 60_000))?.id).not.toBe(id);
    await prisma.orm.public.HighlightUpload.where({ id }).updateAndCount({ checkRetryAt: null });

    const again = (await repository.claimNext('worker-a', 60_000))!;
    expect(again).toMatchObject({ id, generation: 2 });
    expect(await repository.refuse(again, 'worker-a', 'HIGHLIGHT_UPLOAD_INFECTED' as never)).toBe(
      true,
    );
    expect(await read(id)).toMatchObject({
      status: 'REJECTED',
      failureCode: 'HIGHLIGHT_UPLOAD_INFECTED',
    });
  });
});
