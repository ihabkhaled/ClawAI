import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { seedAsset, seedJob } from '../../../__tests__/support/highlight-rows';
import { HighlightSweepRepository } from '../highlight-sweep.repository';

describe.skipIf(!specDatabaseUrl)('HighlightSweepRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightSweepRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightSweepRepository(prisma);
  });

  afterAll(async () => close());

  // This file's rows are dated in the 1970s, so the table-wide sweeps match only them.
  const now = new Date('1975-06-01T00:00:00Z');
  const past = new Date('1975-01-01T00:00:00Z');
  const ended = (overrides: Record<string, unknown> = {}): Promise<string> =>
    seedJob(prisma, {
      status: 'COMPLETED',
      finishedAt: past,
      sourceExpiresAt: past,
      ...overrides,
    });
  const cutoffs = { now, sourceEndedBefore: now, clipsEndedBefore: null } as never;

  it('finds due clip and work files and marks them gone', async () => {
    const jobId = await ended();
    const undated = await ended({ sourceExpiresAt: null });
    const clip = await seedAsset(prisma, jobId, 'CLIP_VIDEO', { expiresAt: past });
    const source = await seedAsset(prisma, jobId, 'SOURCE');
    const old = await seedAsset(prisma, undated, 'AUDIO');

    const clips = (await repository.findDueClipAssets(cutoffs, 50)).map((row) => row.id);
    expect(clips).toContain(clip);
    expect(clips).not.toContain(source);
    const work = (await repository.findDueWorkAssets(cutoffs, 50)).map((row) => row.id);
    expect(work).toEqual(expect.arrayContaining([source, old]));
    expect(work).not.toContain(clip);
    const strict = await repository.findDueWorkAssets(
      { now, sourceEndedBefore: null, clipsEndedBefore: null } as never,
      50,
    );
    expect(strict.map((row) => row.id)).not.toContain(old);
    await repository.markAssetsDeleted([clip, source, old], now);
    expect((await repository.findDueWorkAssets(cutoffs, 50)).map((row) => row.id)).not.toContain(
      source,
    );
  });

  it('finds jobs past retention and deletions nobody holds', async () => {
    const done = await ended();
    const asked = { status: 'DELETING', deleteRequestedAt: past };
    const stuck = await seedJob(prisma, asked);
    const lapsed = await seedJob(prisma, { ...asked, leaseExpiresAt: past });
    const held = await seedJob(prisma, { ...asked, leaseExpiresAt: new Date('1999-01-01') });

    expect(await repository.findJobsPastRetention(now, 50)).toContain(done);
    const found = await repository.findStuckDeletes(now, now, 50);
    expect(found).toEqual(expect.arrayContaining([stuck, lapsed]));
    expect(found).not.toContain(held);
  });

  it('deletes only rows older than the cutoff', async () => {
    const userId = `user-${randomUUID()}`;
    await prisma.orm.public.HighlightOauthState.create({
      stateHash: randomUUID(),
      userId,
      pkceVerifierCipher: 'c',
      expiresAt: past,
    });
    await prisma.orm.public.HighlightYoutubeUserQuotaDay.createAndCount([
      { userId, day: '1975-01-01' },
      { userId, day: '2099-01-01' },
    ]);
    await prisma.orm.public.HighlightJobContinue.create({
      userId,
      jobId: randomUUID(),
      createdAt: past,
    });

    expect(await repository.deleteOauthStates(now)).toBeGreaterThanOrEqual(1);
    expect(await repository.deleteUserQuotaDays('1976-01-01')).toBe(1);
    expect(await repository.deleteJobContinues(now)).toBe(1);
    expect(
      await prisma.orm.public.HighlightYoutubeUserQuotaDay.where({ userId }).all(),
    ).toHaveLength(1);
  });

  it('tells which job folders are deleted, expired or still in use', async () => {
    const gone = randomUUID();
    await prisma.orm.public.HighlightTombstone.create({
      jobId: gone,
      userId: 'user-1',
      jobCreatedAt: past,
    });
    const expired = await ended();
    const active = await seedJob(prisma, { status: 'RUNNING', generation: 4 });

    const facts = await repository.directoryFacts([gone, expired, active], cutoffs);
    expect(facts).toEqual({
      tombstonedIds: [gone],
      sourceExpiredIds: [expired],
      activeGenerations: new Map([[active, 4]]),
    });
  });
});
