import { Injectable, Logger, Optional } from '@nestjs/common';

import { isAllowanceRefusal } from '../../../common/utilities/research-allowance.utility';
import { FetchPurpose } from '../../fetch/enums/fetch-purpose.enum';
import { FetchStrategyKind } from '../../../generated/prisma';
import { FetchService } from '../../fetch/services/fetch.service';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { totalsOf } from '../../governance/utilities/spend-cost.utility';
import { runFetchBatch } from '../../research/utilities/fetch-batch.utility';
import { DEEP_JOB_PAGES_PHASE_MS } from '../constants/deep-research.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { ResearchJobSourceRepository } from '../repositories/research-job-source.repository';
import { sliceLeaseUntil, slicePageRoom } from '../utilities/deep-job-limits.utility';
import { pickPages, readPageOf } from '../utilities/deep-job-sources.utility';
import { headlessPageAllowance } from '../utilities/deep-worker-limits.utility';
import { DeepWorkerFetchGate } from '../services/deep-worker-fetch-gate.service';
import type { SpendScope } from '../../governance/types/research-governance.types';
import type {
  DeepJobPagesFetch,
  DeepJobPhaseResult,
  DeepJobSliceContext,
  DeepJobSourceBrief,
} from '../types/deep-research.types';

/**
 * Reads this slice's share of pages through the ONE fetch path (`FetchService`:
 * domain policy, robots.txt, SSRF checks, size limits, the owner's allowance).
 * Pages are charged to the job before they are fetched; links on them are never
 * followed.
 */
@Injectable()
export class DeepJobPagesManager {
  private readonly logger = new Logger(DeepJobPagesManager.name);

  constructor(
    private readonly fetch: FetchService,
    private readonly jobs: ResearchJobRepository,
    private readonly sources: ResearchJobSourceRepository,
    private readonly spend: ResearchSpendService,
    @Optional() private readonly gate: DeepWorkerFetchGate = new DeepWorkerFetchGate(),
  ) {}

  async run(context: DeepJobSliceContext): Promise<DeepJobPhaseResult> {
    const room = slicePageRoom(context.job, context.prices);
    const targets = room === 0 ? [] : pickPages(await this.sources.briefs(context.job.id), room);
    if (targets.length === 0) {
      return { job: context.job, stop: null, rateLimited: false };
    }
    const charged = await this.jobs.checkpoint({
      jobId: context.job.id,
      leaseToken: context.leaseToken,
      leaseUntil: sliceLeaseUntil(context),
      add: { pagesUsed: targets.length },
      triedSourceIds: targets.map((target) => target.id),
    });
    return charged === null
      ? { job: null, stop: null, rateLimited: false }
      : this.record(context, await this.read(context, targets));
  }

  /** The batch inside a spend scope, so the calls are priced and counted on this job. */
  private async read(
    context: DeepJobSliceContext,
    targets: readonly DeepJobSourceBrief[],
  ): Promise<DeepJobPagesFetch> {
    const { userId } = context.job;
    const scope: SpendScope = { userId, tally: [], closed: false };
    const startedAt = Date.now();
    let refused = false;
    // The headless browser is the dearest way to read a page: only this share of the slice may try it.
    let headlessLeft = headlessPageAllowance(
      targets.length,
      context.limits.headlessPageSharePercent,
    );
    const headlessAllowed = (): boolean => {
      if (context.limits.headlessPageSharePercent >= 100) {
        return true;
      }
      headlessLeft -= 1;
      return headlessLeft >= 0;
    };
    const outcomes = await this.spend.runInScope(scope, () =>
      runFetchBatch(targets, {
        urlOf: (target) => target.url,
        worker: async (target) => {
          try {
            const excludeKinds = headlessAllowed() ? [] : [FetchStrategyKind.HEADLESS_BROWSER];
            // The worker-wide gate holds the pages of every job this container runs under one total.
            const page = await this.gate.run(context.limits.fetchesTotal, () =>
              this.fetch.fetchPage(userId, { url: target.url }, FetchPurpose.PAGE, {
                excludeKinds,
              }),
            );
            return readPageOf(target, page);
          } catch (error) {
            refused = refused || isAllowanceRefusal(error);
            throw error;
          }
        },
        concurrency: context.limits.fetchesPerJob,
        deadlineMs: DEEP_JOB_PAGES_PHASE_MS,
      }),
    );
    // A fetch that outlives the phase lands on the owner's day row, not on the job.
    scope.closed = true;
    const pages = outcomes.flatMap((outcome) =>
      outcome.status === 'OK' && outcome.value !== null && outcome.value !== undefined
        ? [outcome.value]
        : [],
    );
    this.logger.log(
      `research.deep pages job=${context.job.id} asked=${String(targets.length)} read=${String(pages.length)}`,
    );
    return {
      pages,
      refused,
      totals: totalsOf(scope.tally, context.prices),
      elapsedMs: Date.now() - startedAt,
    };
  }

  private async record(
    context: DeepJobSliceContext,
    fetched: DeepJobPagesFetch,
  ): Promise<DeepJobPhaseResult> {
    const job = await this.jobs.checkpoint({
      jobId: context.job.id,
      leaseToken: context.leaseToken,
      leaseUntil: sliceLeaseUntil(context),
      add: {
        pagesRead: fetched.pages.length,
        pageFetches: fetched.totals.pageFetches,
        costMicroUsd: fetched.totals.costMicroUsd,
        activeMs: fetched.elapsedMs,
      },
      readPages: fetched.pages,
      progressed: true,
    });
    const stop = fetched.refused ? DeepJobStopReason.ALLOWANCE_USED : null;
    return { job, stop, rateLimited: false };
  }
}
