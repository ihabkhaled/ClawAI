import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { seedAsset, seedClip, seedJob } from '../../../__tests__/support/highlight-rows';
import { HighlightClipEditRepository } from '../highlight-clip-edit.repository';

describe.skipIf(!specDatabaseUrl)('HighlightClipEditRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightClipEditRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightClipEditRepository(prisma);
  });

  afterAll(async () => close());

  const edit = (jobId: string, clipId: string, userId: string) => ({
    jobId,
    clipId,
    userId,
    startMs: 0,
    endMs: 20_000,
    aspect: 'PORTRAIT' as const,
    framing: 'center',
    captions: true,
  });
  const finish = (clipId: string): Promise<number> =>
    prisma.orm.public.HighlightClipEdit.where({ clipId }).updateAndCount({
      status: 'READY',
      activeKey: null,
    });

  it('sees the source only while it is stored and unexpired', async () => {
    const jobId = await seedJob(prisma);
    const now = new Date();
    expect(await repository.hasSource(jobId, now)).toBe(false);
    await seedAsset(prisma, jobId, 'SOURCE', { expiresAt: new Date(now.getTime() - 1) });
    expect(await repository.hasSource(jobId, now)).toBe(false);
    await seedAsset(prisma, jobId, 'SOURCE', { expiresAt: new Date(now.getTime() + 60_000) });
    expect(await repository.hasSource(jobId, now)).toBe(true);
  });

  it('numbers each re-cut after the last render and allows one at a time per clip', async () => {
    const userId = `user-${randomUUID()}`;
    const jobId = await seedJob(prisma);
    const { clipId } = await seedClip(prisma, jobId);

    expect(await repository.queue(edit(jobId, clipId, userId))).toBeNull();
    expect(await repository.queue(edit(jobId, clipId, userId))).toBe('HIGHLIGHT_CLIP_EDIT_RUNNING');
    await finish(clipId);
    expect(await repository.queue(edit(jobId, clipId, userId))).toBeNull();
    const rows = await prisma.orm.public.HighlightClipEdit.where({ clipId })
      .orderBy((row) => row.renderVersion.asc())
      .all();
    expect(rows.map((row) => [row.renderVersion, row.activeKey])).toEqual([
      [2, null],
      [3, clipId],
    ]);
  });

  it('holds a user to three at once and a clip to its total, even when asked together', async () => {
    const userId = `user-${randomUUID()}`;
    const jobId = await seedJob(prisma);
    const clips: string[] = [];
    for (const rank of [1, 2, 3, 4]) clips.push((await seedClip(prisma, jobId, { rank })).clipId);

    const results = await Promise.all(
      clips.map((clipId) => repository.queue(edit(jobId, clipId, userId))),
    );
    expect(results.filter((result) => result === null)).toHaveLength(3);

    const clipId = clips[0]!;
    let last: string | null = null;
    for (let attempt = 0; attempt < 11 && last === null; attempt += 1) {
      for (const id of clips) await finish(id);
      last = await repository.queue(edit(jobId, clipId, userId));
    }
    expect(last).toBe('HIGHLIGHT_CLIP_EDIT_LIMIT');
    expect(await prisma.orm.public.HighlightClipEdit.where({ clipId }).all()).toHaveLength(10);
  });
});
