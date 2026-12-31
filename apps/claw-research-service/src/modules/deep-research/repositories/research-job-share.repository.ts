import { and } from '@prisma/orm-postgres/orm-client';
import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { ResearchJobShare } from '../../../generated/prisma';
import type {
  DeepShareReadable,
  DeepShareSourceRow,
  DeepShareTakeDown,
} from '../types/deep-share.types';

/** The share links. A link is read only through a job its owner has not removed. */
@Injectable()
export class ResearchJobShareRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** One link per job: a new one replaces the old, whose token stops working in the same write. */
  async replace(
    jobId: string,
    tokenHash: string,
    expiresAt: Date | null,
    now: Date,
  ): Promise<ResearchJobShare> {
    return this.prisma.orm.public.ResearchJobShare.upsert({
      create: { jobId, tokenHash, expiresAt, createdAt: now },
      update: { tokenHash, expiresAt, createdAt: now },
      conflictOn: ['jobId'],
    });
  }

  async findByJob(jobId: string): Promise<ResearchJobShare | null> {
    return this.prisma.orm.public.ResearchJobShare.where({ jobId }).first();
  }

  async deleteByJob(jobId: string): Promise<void> {
    await this.prisma.orm.public.ResearchJobShare.where({ jobId }).deleteAndCount();
  }

  async findReadable(tokenHash: string): Promise<DeepShareReadable | null> {
    const found = await this.prisma.orm.public.ResearchJobShare.where({ tokenHash })
      .where((share) =>
        share.job.some((job) =>
          and(job.deletedAt.isNull(), job.removal.isNull(), job.shareBlock.none()),
        ),
      )
      .include('job', (job) =>
        job.select(
          'userId',
          'status',
          'reportMarkdown',
          'reportRevision',
          'pagesRead',
          'sourcesFound',
          'reportExpiresAt',
        ),
      )
      .first();
    return found === null ? null : withRelation(found, 'job');
  }

  /** The text of one saved version of the owner's report. */
  async readRevision(jobId: string, revision: number): Promise<string | null> {
    const row = await this.prisma.orm.public.ResearchReportRevision.where({ jobId, revision })
      .select('markdown')
      .first();
    return row?.markdown ?? null;
  }

  /** The pages the job really read, cited ones first. */
  async readSources(jobId: string, take: number): Promise<DeepShareSourceRow[]> {
    return this.prisma.orm.public.ResearchJobSource.where({ jobId, fetched: true })
      .select('url', 'host', 'title', 'citationIndex')
      .orderBy([
        (source) => source.citationIndex.asc({ nulls: 'last' }),
        (source) => source.score.desc(),
      ])
      .limit(take)
      .all();
  }

  /** The job a link belongs to, whatever its state: a reported link may be expired or switched off. */
  async findJobIdByTokenHash(tokenHash: string): Promise<string | null> {
    const found = await this.prisma.orm.public.ResearchJobShare.where({ tokenHash })
      .select('jobId')
      .first();
    return found?.jobId ?? null;
  }

  async isBlocked(jobId: string): Promise<boolean> {
    const found = await this.prisma.orm.public.ResearchJobShareBlock.where({ jobId })
      .select('jobId')
      .first();
    return found !== null;
  }

  /** Removes the link and blocks the job in one write. A job that does not exist changes nothing. */
  async takeDown(jobId: string, adminId: string): Promise<DeepShareTakeDown> {
    return this.prisma.transaction(async (tx) => {
      const job = await tx.orm.public.ResearchJob.where({ id: jobId }).select('id').first();
      if (job === null) {
        return { removed: false, blocked: false };
      }
      await tx.orm.public.ResearchJobShareBlock.upsert({
        create: { jobId, blockedBy: adminId },
        update: {},
        conflictOn: ['jobId'],
      });
      const removed = await tx.orm.public.ResearchJobShare.where({ jobId }).deleteAndCount();
      return { removed: removed > 0, blocked: true };
    });
  }

  /** Every link of one person's jobs, for a suspended account. */
  async deleteByUser(userId: string): Promise<number> {
    const removed = await this.prisma.orm.public.ResearchJobShare.where((share) =>
      share.job.some({ userId }),
    ).deleteAndCount();
    return removed;
  }
}
