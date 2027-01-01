import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { seedClip, seedJob } from '../../../__tests__/support/highlight-rows';
import { HighlightClipEditQueueRepository } from '../highlight-clip-edit-queue.repository';

describe.skipIf(!specDatabaseUrl)('HighlightClipEditQueueRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightClipEditQueueRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightClipEditQueueRepository(prisma);
  });

  afterAll(async () => close());

  // Queued in 1970, so these are the oldest re-cuts of the shared database.
  const queued = async (
    jobOverrides: Record<string, unknown> = {},
    createdAt = new Date('1970-01-01'),
  ) => {
    const jobId = await seedJob(prisma, { status: 'COMPLETED', ...jobOverrides });
    const { clipId } = await seedClip(prisma, jobId);
    const row = await prisma.orm.public.HighlightClipEdit.create({
      jobId,
      clipId,
      userId: 'user-1',
      startMs: 0,
      endMs: 1,
      aspect: 'PORTRAIT',
      framing: 'center',
      captions: false,
      renderVersion: 2,
      activeKey: clipId,
      createdAt,
    });
    return { id: row.id, jobId, clipId };
  };
  const read = (id: string) => prisma.orm.public.HighlightClipEdit.where({ id }).first();

  it('gives one worker the oldest re-cut and fences every later write by generation', async () => {
    const made = await queued();
    const now = new Date();
    const claimed = await repository.claimNext(now);
    expect(claimed).toMatchObject({
      id: made.id,
      status: 'RENDERING',
      generation: 1,
      attempts: 1,
    });
    const edit = claimed!;
    expect(await repository.renew(edit, now)).toBe(true);
    expect(await repository.renew({ ...edit, generation: 0 }, now)).toBe(false);
    await repository.release(edit);
    expect(await read(made.id)).toMatchObject({ status: 'QUEUED', leaseExpiresAt: null });

    const again = (await repository.claimNext(now))!;
    expect(again).toMatchObject({ id: made.id, generation: 2, attempts: 2 });
    expect(await repository.transaction((tx) => repository.markReady(tx, edit))).toBe(false);
    expect(await repository.transaction((tx) => repository.markReady(tx, again))).toBe(true);
    expect(await read(made.id)).toMatchObject({ status: 'READY', activeKey: null });
  });

  it('takes over an expired lease and records a failure', async () => {
    const made = await queued();
    await prisma.orm.public.HighlightClipEdit.where({ id: made.id }).updateAndCount({
      status: 'RENDERING',
      leaseExpiresAt: new Date('1971-01-01'),
    });

    const claimed = (await repository.claimNext(new Date()))!;
    expect(claimed.id).toBe(made.id);
    await repository.fail(claimed, 'HIGHLIGHT_RENDER_FAILED');
    expect(await read(made.id)).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_RENDER_FAILED',
      activeKey: null,
      leaseExpiresAt: null,
    });
  });

  it('offers a clip for re-cut only while its job’s results are live', async () => {
    const live = await queued({ clipsExpireAt: new Date('2999-01-01') }, new Date());
    const expired = await queued({ clipsExpireAt: new Date('1971-01-01') }, new Date());
    const target = (made: { jobId: string; clipId: string }) =>
      repository.findTarget(made as never, new Date());

    expect((await target(live))?.job).toMatchObject({ userId: 'user-1', status: 'COMPLETED' });
    expect(await target(expired)).toBeNull();
  });
});
