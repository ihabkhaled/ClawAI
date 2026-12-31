import { Injectable } from '@nestjs/common';

import { Prisma, ResearchTranslationStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { utcDayStart } from '../../governance/utilities/spend-cost.utility';
import { DEEP_TRANSLATION_LOCK_KEY } from '../constants/deep-report.constants';
import { ReportTranslationClaim } from '../enums/report-translation-claim.enum';
import type {
  ReportRevisionSummary,
  ReportSaveInput,
  ReportTranslationClaimInput,
  ReportTranslationClaimResult,
  ReportTranslationFinish,
} from '../types/deep-report.types';

/** The owner's versions of a report, the saved translations and the platform's money for them. */
@Injectable()
export class DeepReportRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** False when another version was saved first, or the job is removed or not this user's. */
  async saveRevision(input: ReportSaveInput): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // The conditional update locks the row: a removal or a second edit cannot slip in before the insert.
      const moved = await tx.researchJob.updateMany({
        where: {
          id: input.jobId,
          userId: input.userId,
          deletedAt: null,
          reportRevision: input.baseRevision,
        },
        data: { reportRevision: input.baseRevision + 1 },
      });
      if (moved.count !== 1) {
        return false;
      }
      await tx.researchReportRevision.create({
        data: {
          jobId: input.jobId,
          revision: input.baseRevision + 1,
          markdown: input.markdown,
        },
      });
      return true;
    });
  }

  async listRevisions(jobId: string): Promise<ReportRevisionSummary[]> {
    return this.prisma.researchReportRevision.findMany({
      where: { jobId },
      select: { revision: true, createdAt: true },
      orderBy: { revision: 'asc' },
    });
  }

  async findRevision(jobId: string, revision: number): Promise<{ markdown: string } | null> {
    return this.prisma.researchReportRevision.findUnique({
      where: { jobId_revision: { jobId, revision } },
      select: { markdown: true },
    });
  }

  async findTranslation(
    jobId: string,
    revision: number,
    locale: string,
  ): Promise<{ status: ResearchTranslationStatus; markdown: string | null } | null> {
    return this.prisma.researchReportTranslation.findUnique({
      where: { jobId_revision_locale: { jobId, revision, locale } },
      select: { status: true, markdown: true },
    });
  }

  /**
   * Takes the right to translate and HOLDS the worst case against the day in one locked transaction, before any call.
   * A saved or running translation is answered instead, so one text is never paid for twice.
   */
  async claimTranslation(
    input: ReportTranslationClaimInput,
  ): Promise<ReportTranslationClaimResult> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${DEEP_TRANSLATION_LOCK_KEY}, 0))`;
      // Locks the job, so it cannot be removed between this check and the insert.
      const job = await tx.$queryRaw<unknown[]>(
        Prisma.sql`SELECT "id" FROM "research_jobs" WHERE "id" = ${input.jobId} AND "userId" = ${input.userId} AND "deletedAt" IS NULL FOR UPDATE`,
      );
      if (job.length === 0) {
        return { claim: ReportTranslationClaim.GONE };
      }
      const key = { jobId: input.jobId, revision: input.revision, locale: input.locale };
      const kept = await tx.researchReportTranslation.findUnique({
        where: { jobId_revision_locale: key },
      });
      if (kept?.status === ResearchTranslationStatus.READY) {
        return { claim: ReportTranslationClaim.READY };
      }
      if (
        kept?.status === ResearchTranslationStatus.PENDING &&
        kept.updatedAt > input.staleBefore
      ) {
        return { claim: ReportTranslationClaim.PENDING };
      }
      const refusal = await this.overLimit(tx, input);
      if (refusal !== null) {
        return { claim: refusal };
      }
      const spend = await tx.researchTranslationSpend.create({
        data: {
          userId: input.requesterId,
          jobId: input.jobId,
          locale: input.locale,
          heldMicroUsd: BigInt(input.heldMicroUsd),
          model: input.model,
          createdAt: input.now,
        },
      });
      const row = await tx.researchReportTranslation.upsert({
        where: { jobId_revision_locale: key },
        create: { ...key, spendId: spend.id },
        update: { status: ResearchTranslationStatus.PENDING, markdown: null, spendId: spend.id },
      });
      return { claim: ReportTranslationClaim.CLAIMED, translationId: row.id, spendId: spend.id };
    });
  }

  /**
   * False once the report was removed or a newer attempt took over: the old one then sends nothing more. It also
   * marks the attempt alive, so a long report is never taken for abandoned and paid for a second time.
   */
  async stillClaimed(translationId: string, spendId: string): Promise<boolean> {
    const rows = await this.prisma.researchReportTranslation.updateMany({
      where: { id: translationId, spendId, status: ResearchTranslationStatus.PENDING },
      data: { updatedAt: new Date() },
    });
    return rows.count === 1;
  }

  async finishTranslation(input: ReportTranslationFinish): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.researchTranslationSpend.update({
        where: { id: input.spendId },
        data: { heldMicroUsd: 0n, costMicroUsd: BigInt(input.costMicroUsd), settledAt: input.now },
      });
      await tx.researchReportTranslation.updateMany({
        where: { id: input.translationId, spendId: input.spendId },
        data:
          input.markdown === null
            ? { status: ResearchTranslationStatus.FAILED }
            : { status: ResearchTranslationStatus.READY, markdown: input.markdown },
      });
    });
  }

  private async overLimit(
    tx: Prisma.TransactionClient,
    input: ReportTranslationClaimInput,
  ): Promise<ReportTranslationClaim | null> {
    const today = { createdAt: { gte: utcDayStart(input.now) } };
    const mine = await tx.researchTranslationSpend.count({
      where: { ...today, userId: input.requesterId },
    });
    if (mine >= input.perUserPerDay) {
      return ReportTranslationClaim.USER_LIMIT;
    }
    const spent = await tx.researchTranslationSpend.aggregate({
      where: today,
      _sum: { heldMicroUsd: true, costMicroUsd: true },
    });
    const total = Number(spent._sum.heldMicroUsd ?? 0n) + Number(spent._sum.costMicroUsd ?? 0n);
    return total + input.heldMicroUsd > input.dailyCapMicroUsd
      ? ReportTranslationClaim.DAILY_LIMIT
      : null;
  }
}
