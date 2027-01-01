import { and, or } from '@prisma/orm-postgres/orm-client';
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
import type { ResearchJobCondition } from '../../deep-research/types/deep-job-condition.types';
import { ACCOUNT_DELETION_BATCH_SIZE } from '../constants/account-deletion.constants';
import { type AccountDeletionCounts, type BatchCount } from '../types/account-deletion.types';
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
      () =>
        this.ids(
          this.prisma.orm.public.ResearchClaim.where({ userId })
            .select('id')
            .limit(ACCOUNT_DELETION_BATCH_SIZE)
            .all(),
        ),
      async (ids) => {
        const removedEvidence = await this.prisma.orm.public.ResearchClaimEvidence.where((edge) =>
          edge.claimId.in(ids),
        ).deleteAndCount();
        claimEvidence.count += removedEvidence;
        return this.removed(
          this.prisma.orm.public.ResearchClaim.where({ userId })
            .where((claim) => claim.id.in(ids))
            .deleteAndCount(),
        );
      },
    );
    const sources = await drainInBatches(
      () =>
        this.ids(
          this.prisma.orm.public.ResearchSource.where({ userId })
            .select('id')
            .limit(ACCOUNT_DELETION_BATCH_SIZE)
            .all(),
        ),
      (ids) =>
        this.removed(
          this.prisma.orm.public.ResearchSource.where({ userId })
            .where((source) => source.id.in(ids))
            .deleteAndCount(),
        ),
    );
    const runs = await drainInBatches(
      () =>
        this.ids(
          this.prisma.orm.public.ResearchRun.where({ userId })
            .select('id')
            .limit(ACCOUNT_DELETION_BATCH_SIZE)
            .all(),
        ),
      (ids) =>
        this.removed(
          this.prisma.orm.public.ResearchRun.where({ userId })
            .where((run) => run.id.in(ids))
            .deleteAndCount(),
        ),
    );
    const jobSources = { count: 0 };
    const jobCharges = { count: 0 };
    const jobs = await drainInBatches(
      () =>
        this.ids(
          this.prisma.orm.public.ResearchJob.where({ userId })
            .where((job) => or(knownPricePolicy()(job), job.settledAt.isNotNull()))
            .select('id')
            .limit(ACCOUNT_DELETION_BATCH_SIZE)
            .all(),
        ),
      async (ids) => {
        const removed = await this.prisma.orm.public.ResearchJobSource.where((source) =>
          source.jobId.in(ids),
        ).deleteAndCount();
        jobSources.count += removed;
        const charges = await this.prisma.orm.public.ResearchJobCharge.where((charge) =>
          charge.jobId.in(ids),
        ).deleteAndCount();
        jobCharges.count += charges;
        return this.removed(
          this.prisma.orm.public.ResearchJob.where({ userId })
            .where((job) => job.id.in(ids))
            .deleteAndCount(),
        );
      },
    );
    const jobsKeptForSettlement = await this.emptyJobsKeptForSettlement(userId);
    const crawlPages = { count: 0 };
    const crawlRuns = await drainInBatches(
      () =>
        this.ids(
          this.prisma.orm.public.RuntimeCrawlRun.where({ userId })
            .select('id')
            .limit(ACCOUNT_DELETION_BATCH_SIZE)
            .all(),
        ),
      async (ids) => {
        const removed = await this.prisma.orm.public.RuntimeCrawlPage.where((page) =>
          page.runId.in(ids),
        ).deleteAndCount();
        crawlPages.count += removed;
        return this.removed(
          this.prisma.orm.public.RuntimeCrawlRun.where({ userId })
            .where((run) => run.id.in(ids))
            .deleteAndCount(),
        );
      },
    );
    const searchRuns = await drainInBatches(
      () =>
        this.ids(
          this.prisma.orm.public.SearchRun.where({ userId })
            .select('id')
            .limit(ACCOUNT_DELETION_BATCH_SIZE)
            .all(),
        ),
      (ids) =>
        this.removed(
          this.prisma.orm.public.SearchRun.where({ userId })
            .where((run) => run.id.in(ids))
            .deleteAndCount(),
        ),
    );
    const fetchJobs = await drainInBatches(
      () =>
        this.ids(
          this.prisma.orm.public.FetchJob.where({ userId })
            .select('id')
            .limit(ACCOUNT_DELETION_BATCH_SIZE)
            .all(),
        ),
      (ids) =>
        this.removed(
          this.prisma.orm.public.FetchJob.where({ userId })
            .where((job) => job.id.in(ids))
            .deleteAndCount(),
        ),
    );
    await this.prisma.orm.public.ResearchTranslationSpend.where({ userId }).updateAndCount({
      userId: anonymousPlaceholder(),
      jobId: '',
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
    const kept: ResearchJobCondition = (job) =>
      and(job.userId.eq(userId), unsettledUnknownPolicy()(job));
    // The reason lets the retention sweep delete the row once it is settled, whenever that is.
    const noText = { ...REMOVED_JOB_TEXTS, removal: ResearchJobRemoval.ACCOUNT };
    return this.prisma.transaction(async (tx) => {
      await tx.orm.public.ResearchJobSource.where((source) =>
        source.job.some(kept),
      ).deleteAndCount();
      await tx.orm.public.ResearchReportRevision.where((revision) =>
        revision.job.some(kept),
      ).deleteAndCount();
      await tx.orm.public.ResearchReportTranslation.where((translation) =>
        translation.job.some(kept),
      ).deleteAndCount();
      await tx.orm.public.ResearchJob.where(kept)
        .where(writtenReport())
        .updateAndCount(REMOVED_REPORT);
      await tx.orm.public.ResearchJob.where(kept)
        .where({ deletedAt: null })
        .where((job) => job.status.in(FINISHED_JOB_STATUSES))
        .updateAndCount({ deletedAt: new Date() });
      const active = await tx.orm.public.ResearchJob.where(kept)
        .where((job) => job.status.notIn(FINISHED_JOB_STATUSES))
        .updateAndCount({ ...noText, cancelRequested: true });
      const ended = await tx.orm.public.ResearchJob.where(kept)
        .where((job) => job.status.in(FINISHED_JOB_STATUSES))
        .updateAndCount(noText);
      await stripPlanStates(tx, kept);
      return active + ended;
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
      async () =>
        this.prisma.orm.public.ResearchCostEntry.where({ userId })
          .select('id', 'origin')
          .limit(ACCOUNT_DELETION_BATCH_SIZE)
          .all(),
      async (rows) =>
        this.prisma.transaction(async (tx) => {
          let count = 0;
          for (const row of rows) {
            const placeholder = anonymousPlaceholder();
            count += await tx.orm.public.ResearchCostEntry.where({
              id: row.id,
              userId,
            }).updateAndCount({
              userId: placeholder,
              threadId: null,
              jobRef: null,
              ...(row.origin === ResearchCostOrigin.DIRECT
                ? { ledgerKey: `direct:${placeholder}` }
                : {}),
            });
          }
          return { count };
        }, DEEP_JOB_TX_OPTIONS),
    );
  }

  /** The speech ledger holds money against the platform's daily budget: the user id is replaced. */
  private async anonymiseMediaTranscriptions(userId: string): Promise<number> {
    return drainInBatches(
      () =>
        this.ids(
          this.prisma.orm.public.ResearchMediaTranscription.where({ userId })
            .select('id')
            .limit(ACCOUNT_DELETION_BATCH_SIZE)
            .all(),
        ),
      async (ids) =>
        this.prisma.transaction(async (tx) => {
          let count = 0;
          for (const id of ids) {
            count += await tx.orm.public.ResearchMediaTranscription.where({
              id,
              userId,
            }).updateAndCount({ userId: anonymousPlaceholder() });
          }
          return { count };
        }, DEEP_JOB_TX_OPTIONS),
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
    const { orm } = this.prisma;
    const results = await Promise.all([
      orm.public.RuntimeCrawlConfig.where(where).updateAndCount(data),
      orm.public.ResearchJobConfig.where(where).updateAndCount(data),
      orm.public.ResearchJobPlanLimit.where(where).updateAndCount(data),
      orm.public.ResearchGovernanceConfig.where(where).updateAndCount(data),
      orm.public.ResearchPlanLimit.where(where).updateAndCount(data),
      orm.public.TunableSetting.where({ updatedByUserId: userId }).updateAndCount({
        updatedByUserId: null,
      }),
      orm.public.TunableSettingHistory.where({ actorUserId: userId }).updateAndCount({
        actorUserId: null,
      }),
    ]);
    return results.reduce((sum, count) => sum + count, 0);
  }

  private async ids(rows: PromiseLike<Array<{ id: string }>>): Promise<string[]> {
    return (await rows).map((row) => row.id);
  }

  private async removed(count: Promise<number>): Promise<BatchCount> {
    return { count: await count };
  }
}
