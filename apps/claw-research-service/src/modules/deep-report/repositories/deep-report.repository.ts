import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { ResearchTranslationStatus } from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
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
    return this.prisma.transaction(async (tx) => {
      // The conditional update locks the row: a removal or a second edit cannot slip in before the insert.
      const moved = await tx.orm.public.ResearchJob.where({
        id: input.jobId,
        userId: input.userId,
        deletedAt: null,
        reportRevision: input.baseRevision,
      }).updateAndCount({ reportRevision: input.baseRevision + 1 });
      if (moved !== 1) {
        return false;
      }
      await tx.orm.public.ResearchReportRevision.create({
        jobId: input.jobId,
        revision: input.baseRevision + 1,
        markdown: input.markdown,
      });
      return true;
    });
  }

  async listRevisions(jobId: string): Promise<ReportRevisionSummary[]> {
    return this.prisma.orm.public.ResearchReportRevision.where({ jobId })
      .select('revision', 'createdAt')
      .orderBy((revision) => revision.revision.asc())
      .all();
  }

  async findRevision(jobId: string, revision: number): Promise<{ markdown: string } | null> {
    return this.prisma.orm.public.ResearchReportRevision.where({ jobId, revision })
      .select('markdown')
      .first();
  }

  async findTranslation(
    jobId: string,
    revision: number,
    locale: string,
  ): Promise<{ status: ResearchTranslationStatus; markdown: string | null } | null> {
    return this.prisma.orm.public.ResearchReportTranslation.where({ jobId, revision, locale })
      .select('status', 'markdown')
      .first();
  }

  /**
   * Takes the right to translate and HOLDS the worst case against the day in one locked transaction, before any call.
   * A saved or running translation is answered instead, so one text is never paid for twice.
   */
  async claimTranslation(
    input: ReportTranslationClaimInput,
  ): Promise<ReportTranslationClaimResult> {
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${DEEP_TRANSLATION_LOCK_KEY}, 0))`
          .affectedCount()
          .build(),
      );
      // Locks the job, so it cannot be removed between this check and the insert.
      const job = await tx.orm.public.ResearchJob.where({
        id: input.jobId,
        userId: input.userId,
        deletedAt: null,
      })
        .select('id')
        .forUpdate()
        .first();
      if (job === null) {
        return { claim: ReportTranslationClaim.GONE };
      }
      const key = { jobId: input.jobId, revision: input.revision, locale: input.locale };
      const kept = await tx.orm.public.ResearchReportTranslation.where(key).first();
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
      const spend = await tx.orm.public.ResearchTranslationSpend.create({
        userId: input.requesterId,
        jobId: input.jobId,
        locale: input.locale,
        heldMicroUsd: BigInt(input.heldMicroUsd),
        model: input.model,
        createdAt: input.now,
      });
      const row = await tx.orm.public.ResearchReportTranslation.upsert({
        create: { ...key, spendId: spend.id },
        update: { status: ResearchTranslationStatus.PENDING, markdown: null, spendId: spend.id },
        conflictOn: ['jobId', 'revision', 'locale'],
      });
      return { claim: ReportTranslationClaim.CLAIMED, translationId: row.id, spendId: spend.id };
    });
  }

  /**
   * False once the report was removed or a newer attempt took over: the old one then sends nothing more. It also
   * marks the attempt alive, so a long report is never taken for abandoned and paid for a second time.
   */
  async stillClaimed(translationId: string, spendId: string): Promise<boolean> {
    const rows = await this.prisma.orm.public.ResearchReportTranslation.where({
      id: translationId,
      spendId,
      status: ResearchTranslationStatus.PENDING,
    }).updateAndCount({ updatedAt: new Date() });
    return rows === 1;
  }

  async finishTranslation(input: ReportTranslationFinish): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      requireRow(
        await tx.orm.public.ResearchTranslationSpend.where({ id: input.spendId }).updateFirst({
          heldMicroUsd: 0n,
          costMicroUsd: BigInt(input.costMicroUsd),
          settledAt: input.now,
        }),
        'ResearchTranslationSpend',
      );
      await tx.orm.public.ResearchReportTranslation.where({
        id: input.translationId,
        spendId: input.spendId,
      }).updateAndCount(
        input.markdown === null
          ? { status: ResearchTranslationStatus.FAILED }
          : { status: ResearchTranslationStatus.READY, markdown: input.markdown },
      );
    });
  }

  private async overLimit(
    tx: PrismaSession,
    input: ReportTranslationClaimInput,
  ): Promise<ReportTranslationClaim | null> {
    const since = utcDayStart(input.now);
    const { mine } = await tx.orm.public.ResearchTranslationSpend.where({
      userId: input.requesterId,
    })
      .where((spend) => spend.createdAt.gte(since))
      .aggregate((agg) => ({ mine: agg.count() }));
    if (mine >= input.perUserPerDay) {
      return ReportTranslationClaim.USER_LIMIT;
    }
    const spent = await tx.orm.public.ResearchTranslationSpend.where((spend) =>
      spend.createdAt.gte(since),
    ).aggregate((agg) => ({
      held: agg.sum('heldMicroUsd'),
      cost: agg.sum('costMicroUsd'),
    }));
    const total = Number(spent.held ?? 0) + Number(spent.cost ?? 0);
    return total + input.heldMicroUsd > input.dailyCapMicroUsd
      ? ReportTranslationClaim.DAILY_LIMIT
      : null;
  }
}
