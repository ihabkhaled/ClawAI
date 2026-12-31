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
    return this.prisma.researchJobShare.upsert({
      where: { jobId },
      create: { jobId, tokenHash, expiresAt, createdAt: now },
      update: { tokenHash, expiresAt, createdAt: now },
    });
  }

  async findByJob(jobId: string): Promise<ResearchJobShare | null> {
    return this.prisma.researchJobShare.findUnique({ where: { jobId } });
  }

  async deleteByJob(jobId: string): Promise<void> {
    await this.prisma.researchJobShare.deleteMany({ where: { jobId } });
  }

  async findReadable(tokenHash: string): Promise<DeepShareReadable | null> {
    return this.prisma.researchJobShare.findFirst({
      where: { tokenHash, job: { deletedAt: null, removal: null, shareBlock: null } },
      include: {
        job: {
          select: {
            userId: true,
            status: true,
            reportMarkdown: true,
            reportRevision: true,
            pagesRead: true,
            sourcesFound: true,
            reportExpiresAt: true,
          },
        },
      },
    });
  }

  /** The text of one saved version of the owner's report. */
  async readRevision(jobId: string, revision: number): Promise<string | null> {
    const row = await this.prisma.researchReportRevision.findUnique({
      where: { jobId_revision: { jobId, revision } },
      select: { markdown: true },
    });
    return row?.markdown ?? null;
  }

  /** The pages the job really read, cited ones first. */
  async readSources(jobId: string, take: number): Promise<DeepShareSourceRow[]> {
    return this.prisma.researchJobSource.findMany({
      where: { jobId, fetched: true },
      select: { url: true, host: true, title: true, citationIndex: true },
      orderBy: [{ citationIndex: { sort: 'asc', nulls: 'last' } }, { score: 'desc' }],
      take,
    });
  }

  /** The job a link belongs to, whatever its state: a reported link may be expired or switched off. */
  async findJobIdByTokenHash(tokenHash: string): Promise<string | null> {
    const found = await this.prisma.researchJobShare.findUnique({
      where: { tokenHash },
      select: { jobId: true },
    });
    return found?.jobId ?? null;
  }

  async isBlocked(jobId: string): Promise<boolean> {
    const found = await this.prisma.researchJobShareBlock.findUnique({
      where: { jobId },
      select: { jobId: true },
    });
    return found !== null;
  }

  /** Removes the link and blocks the job in one write. A job that does not exist changes nothing. */
  async takeDown(jobId: string, adminId: string): Promise<DeepShareTakeDown> {
    return this.prisma.$transaction(async (tx) => {
      const job = await tx.researchJob.findUnique({ where: { id: jobId }, select: { id: true } });
      if (job === null) {
        return { removed: false, blocked: false };
      }
      await tx.researchJobShareBlock.upsert({
        where: { jobId },
        create: { jobId, blockedBy: adminId },
        update: {},
      });
      const removed = await tx.researchJobShare.deleteMany({ where: { jobId } });
      return { removed: removed.count > 0, blocked: true };
    });
  }

  /** Every link of one person's jobs, for a suspended account. */
  async deleteByUser(userId: string): Promise<number> {
    const removed = await this.prisma.researchJobShare.deleteMany({ where: { job: { userId } } });
    return removed.count;
  }
}
