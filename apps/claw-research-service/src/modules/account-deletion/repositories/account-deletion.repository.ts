import { Injectable } from '@nestjs/common';

import { ResearchCostOrigin, ResearchJobRemoval } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  DEEP_JOB_TX_OPTIONS,
  FINISHED_JOB_STATUSES,
} from '../../deep-research/utilities/deep-job-queries.utility';
import {
  REMOVED_JOB_TEXTS,
  REMOVED_REPORT,
  writtenReport,
} from '../../deep-research/utilities/deep-job-removal.utility';
import { stripPlanStates } from '../../deep-research/utilities/deep-job-removal-write.utility';
import {
  knownPricePolicy,
  unsettledUnknownPolicy,
} from '../../deep-research/utilities/deep-price-policy.utility';
import { ACCOUNT_DELETION_BATCH_SIZE } from '../constants/account-deletion.constants';
import { type AccountDeletionCounts } from '../types/account-deletion.types';
import { anonymousPlaceholder } from '../utilities/anonymous-placeholder.utility';
import { drainInBatches } from '../utilities/drain-in-batches.utility';

@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Hard-deletes everything the research service holds for one user: claim evidence, claims,
   * sources and runs, background jobs with their sources and charges, runtime crawls with their pages,
   * search runs and fetch jobs. Every lookup and every delete carries the user id from the event
   * and nothing else, in bounded batches, children before parents. The shared page cache has no
   * user and stays. The spend ledger and the speech-to-text ledger feed the platform's budget
   * sums, so those rows stay with every personal identifier replaced. A second run finds nothing.
   * One exception: a job that still owes its settlement under a price rule this image does not run is
   * emptied and kept (see `emptyJobsKeptForSettlement`); a later round or the retention sweep removes it once settled.
   */
  async deleteAllForUser(userId: string): Promise<AccountDeletionCounts> {
    const claimEvidence = { count: 0 };
    const claims = await drainInBatches(
      () => this.ids(this.prisma.researchClaim.findMany({ where: { userId }, ...this.page() })),
      async (ids) => {
        const evidence = await this.prisma.researchClaimEvidence.deleteMany({
          where: { claimId: { in: ids } },
        });
        claimEvidence.count += evidence.count;
        return this.prisma.researchClaim.deleteMany({ where: { id: { in: ids }, userId } });
      },
    );
    const sources = await drainInBatches(
      () => this.ids(this.prisma.researchSource.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.researchSource.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const runs = await drainInBatches(
      () => this.ids(this.prisma.researchRun.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.researchRun.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const jobSources = { count: 0 };
    const jobCharges = { count: 0 };
    const jobs = await drainInBatches(
      () =>
        this.ids(
          this.prisma.researchJob.findMany({
            where: { userId, OR: [knownPricePolicy(), { settledAt: { not: null } }] },
            ...this.page(),
          }),
        ),
      async (ids) => {
        const removed = await this.prisma.researchJobSource.deleteMany({
          where: { jobId: { in: ids } },
        });
        jobSources.count += removed.count;
        const charges = await this.prisma.researchJobCharge.deleteMany({
          where: { jobId: { in: ids } },
        });
        jobCharges.count += charges.count;
        return this.prisma.researchJob.deleteMany({ where: { id: { in: ids }, userId } });
      },
    );
    const jobsKeptForSettlement = await this.emptyJobsKeptForSettlement(userId);
    const crawlPages = { count: 0 };
    const crawlRuns = await drainInBatches(
      () => this.ids(this.prisma.runtimeCrawlRun.findMany({ where: { userId }, ...this.page() })),
      async (ids) => {
        const removed = await this.prisma.runtimeCrawlPage.deleteMany({
          where: { runId: { in: ids } },
        });
        crawlPages.count += removed.count;
        return this.prisma.runtimeCrawlRun.deleteMany({ where: { id: { in: ids }, userId } });
      },
    );
    const searchRuns = await drainInBatches(
      () => this.ids(this.prisma.searchRun.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.searchRun.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const fetchJobs = await drainInBatches(
      () => this.ids(this.prisma.fetchJob.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.fetchJob.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    await this.prisma.researchTranslationSpend.updateMany({
      where: { userId },
      data: { userId: anonymousPlaceholder(), jobId: '' },
    });
    const costEntriesAnonymised = await this.anonymiseCostEntries(userId);
    const mediaTranscriptionsAnonymised = await this.anonymiseMediaTranscriptions(userId);
    const settingStamps = await this.clearSettingStamps(userId);
    return {
      claimEvidence: claimEvidence.count,
      claims,
      sources,
      runs,
      jobSources: jobSources.count,
      jobCharges: jobCharges.count,
      jobs,
      jobsKeptForSettlement,
      crawlPages: crawlPages.count,
      crawlRuns,
      searchRuns,
      fetchJobs,
      costEntriesAnonymised,
      mediaTranscriptionsAnonymised,
      settingStamps,
    };
  }

  /**
   * Jobs whose price only a newer image can settle. Deleting one would lose what the owner is owed, so its sources
   * and texts go and the bare row stays: a job still running is asked to stop, an ended one is hidden, and the mark
   * keeps the fact that a report existed. No text of the person is left on it.
   */
  private async emptyJobsKeptForSettlement(userId: string): Promise<number> {
    const kept = { userId, ...unsettledUnknownPolicy() };
    // The reason lets the retention sweep delete the row once it is settled, whenever that is.
    const noText = { ...REMOVED_JOB_TEXTS, removal: ResearchJobRemoval.ACCOUNT };
    return this.prisma.$transaction(async (tx) => {
      await tx.researchJobSource.deleteMany({ where: { job: kept } });
      await tx.researchReportRevision.deleteMany({ where: { job: kept } });
      await tx.researchReportTranslation.deleteMany({ where: { job: kept } });
      await tx.researchJob.updateMany({
        where: { AND: [kept, writtenReport()] },
        data: REMOVED_REPORT,
      });
      await tx.researchJob.updateMany({
        where: { ...kept, deletedAt: null, status: { in: FINISHED_JOB_STATUSES } },
        data: { deletedAt: new Date() },
      });
      const active = await tx.researchJob.updateMany({
        where: { ...kept, status: { notIn: FINISHED_JOB_STATUSES } },
        data: { ...noText, cancelRequested: true },
      });
      const ended = await tx.researchJob.updateMany({
        where: { ...kept, status: { in: FINISHED_JOB_STATUSES } },
        data: noText,
      });
      await stripPlanStates(tx, kept);
      return active.count + ended.count;
    }, DEEP_JOB_TX_OPTIONS);
  }

  /**
   * The spend ledger sums the platform's monthly money and the per-plan allowances, so its rows
   * stay. The user id becomes a random placeholder, the thread and job reference go, and a
   * per-day `direct:<userId>:<day>` key is rewritten. A run row keeps its `run:<runId>` key so
   * a run still closing can find it; that id is a random one that names no person.
   */
  private async anonymiseCostEntries(userId: string): Promise<number> {
    return drainInBatches(
      () =>
        this.prisma.researchCostEntry.findMany({
          where: { userId },
          select: { id: true, origin: true },
          take: ACCOUNT_DELETION_BATCH_SIZE,
        }),
      async (rows) => {
        const results = await this.prisma.$transaction(
          rows.map((row) => {
            const placeholder = anonymousPlaceholder();
            return this.prisma.researchCostEntry.updateMany({
              where: { id: row.id, userId },
              data: {
                userId: placeholder,
                threadId: null,
                jobRef: null,
                ...(row.origin === ResearchCostOrigin.DIRECT
                  ? { ledgerKey: `direct:${placeholder}` }
                  : {}),
              },
            });
          }),
        );
        return { count: results.reduce((sum, result) => sum + result.count, 0) };
      },
    );
  }

  /** The speech ledger holds money against the platform's daily budget: the user id is replaced. */
  private async anonymiseMediaTranscriptions(userId: string): Promise<number> {
    return drainInBatches(
      () =>
        this.ids(
          this.prisma.researchMediaTranscription.findMany({ where: { userId }, ...this.page() }),
        ),
      async (ids) => {
        const results = await this.prisma.$transaction(
          ids.map((id) =>
            this.prisma.researchMediaTranscription.updateMany({
              where: { id, userId },
              data: { userId: anonymousPlaceholder() },
            }),
          ),
        );
        return { count: results.reduce((sum, result) => sum + result.count, 0) };
      },
    );
  }

  /**
   * An admin's "last edited by" on the settings rows: the stamp is cleared, the settings stay. This covers the
   * registry tables too (`tunable_settings.updated_by_user_id`, `tunable_setting_history.actor_user_id`, rule 76):
   * both hold an opaque user id with no foreign key, so erasure clears it here and the history row stays.
   */
  private async clearSettingStamps(userId: string): Promise<number> {
    const where = { updatedBy: userId };
    const data = { updatedBy: null };
    const results = await Promise.all([
      this.prisma.runtimeCrawlConfig.updateMany({ where, data }),
      this.prisma.researchJobConfig.updateMany({ where, data }),
      this.prisma.researchJobPlanLimit.updateMany({ where, data }),
      this.prisma.researchGovernanceConfig.updateMany({ where, data }),
      this.prisma.researchPlanLimit.updateMany({ where, data }),
      this.prisma.tunableSetting.updateMany({
        where: { updatedByUserId: userId },
        data: { updatedByUserId: null },
      }),
      this.prisma.tunableSettingHistory.updateMany({
        where: { actorUserId: userId },
        data: { actorUserId: null },
      }),
    ]);
    return results.reduce((sum, result) => sum + result.count, 0);
  }

  private page(): { select: { id: true }; take: number } {
    return { select: { id: true }, take: ACCOUNT_DELETION_BATCH_SIZE };
  }

  private async ids(rows: Promise<Array<{ id: string }>>): Promise<string[]> {
    return (await rows).map((row) => row.id);
  }
}
