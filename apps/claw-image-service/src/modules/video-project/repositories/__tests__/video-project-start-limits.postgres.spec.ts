// Videos started at the same moment, on a real PostgreSQL: the per-user limits must still hold. Opt-in:
// VIDEO_PG_URL=<url of a migrated throwaway database> runs it; without it the file is skipped.
import { randomUUID } from 'node:crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaClient, VideoProjectStatus } from '../../../../generated/prisma';
import { VideoProjectRepository } from '../video-project.repository';

const URL = process.env['VIDEO_PG_URL'];
const NOW = new Date();
const LIMITS = { perUserAtOnce: 1, freePerMonth: 1, freeSince: new Date(0) };

describe.skipIf(URL === undefined)('starting several videos at once on PostgreSQL', () => {
  let prisma: PrismaClient;
  let repository: VideoProjectRepository;
  // Made here, not in the body: the body runs even when the suite is skipped.
  beforeAll(() => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: URL ?? '' }) });
    repository = new VideoProjectRepository(prisma as never);
  });
  afterAll(() => prisma.$disconnect());

  const drafts = async (userId: string, payer: 'PLAN_FREE_COUNT' | 'CREDIT'): Promise<string[]> => {
    const rows = await Promise.all(
      Array.from({ length: 6 }, () =>
        prisma.videoProject.create({
          data: {
            userId,
            title: 'placeholder',
            kind: 'DRAWN',
            shape: '16:9',
            height: 720,
            fps: 30,
            targetSeconds: 8,
            status: VideoProjectStatus.DRAFT,
            payer,
            spec: {},
            quotedMicroUsd: 0,
            quoteExpiresAt: new Date(NOW.getTime() + 3_600_000),
          },
          select: { id: true },
        }),
      ),
    );
    return rows.map((row) => row.id);
  };

  const startAll = async (
    userId: string,
    ids: string[],
    limits: typeof LIMITS,
  ): Promise<number> => {
    await Promise.all(ids.map((id) => repository.confirmStart(id, userId, NOW, limits)));
    return prisma.videoProject.count({ where: { userId, status: VideoProjectStatus.QUEUED } });
  };

  it('lets only the allowed number run at once', async () => {
    const userId = `paid-${randomUUID()}`;
    const ids = await drafts(userId, 'CREDIT');

    await expect(startAll(userId, ids, LIMITS)).resolves.toBe(1);
  });

  it('gives only one free video a month', async () => {
    const userId = `free-${randomUUID()}`;
    const ids = await drafts(userId, 'PLAN_FREE_COUNT');

    await expect(startAll(userId, ids, { ...LIMITS, perUserAtOnce: 10 })).resolves.toBe(1);
  });
});
