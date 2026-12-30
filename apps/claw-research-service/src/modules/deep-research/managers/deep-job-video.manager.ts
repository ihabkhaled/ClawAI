import { Injectable, Logger } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import type { SpendScope } from '../../governance/types/research-governance.types';
import { PlatformContentKind } from '../../platform-content/enums/platform-content-kind.enum';
import { normalizeRecord } from '../../platform-content/utilities/normalize-record.utility';
import { PlatformReadService } from '../../vendor-read/services/platform-read.service';
import {
  DEEP_VIDEO_AFTER,
  DEEP_VIDEO_HOSTS,
  DEEP_VIDEO_OPERATION_PREFIX,
  DEEP_VIDEO_LINE as LINE,
} from '../constants/deep-video.constants';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { DeepJobStep } from '../enums/deep-job-step.enum';
import type { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { ResearchJobChargeRepository } from '../repositories/research-job-charge.repository';
import { ResearchJobSourceRepository } from '../repositories/research-job-source.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepJobLedgerService } from '../services/deep-job-ledger.service';
import type { DeepJobOptionWork } from '../types/deep-job-option.types';
import type { DeepVideoRead } from '../types/deep-video.types';
import type {
  DeepJobPlanState,
  DeepJobReadPage,
  DeepJobSliceContext,
  DeepJobStepResult,
} from '../types/deep-research.types';
import { sliceLeaseUntil } from '../utilities/deep-job-limits.utility';
import { optionCapsOf } from '../utilities/deep-job-money.utility';
import { planStateOf } from '../utilities/deep-job-plan-state.utility';
import {
  optionWorkOf,
  plannedUnitsOf,
  withOptionWork,
  withUnits,
} from '../utilities/deep-option-work.utility';
import { hasPageText, platformRecordPage } from '../utilities/platform-record-page.utility';

/**
 * The video option of a job: the transcript (and the top comments the vendor returns) of the YouTube videos the job
 * found, one video per slice, paid from the option's own price line. Nothing watches or listens to the video. A video
 * that gives no words is not charged, and an option that fails never ends the job.
 */
@Injectable()
export class DeepJobVideoManager {
  private readonly logger = new Logger(DeepJobVideoManager.name);

  constructor(
    private readonly charges: ResearchJobChargeRepository,
    private readonly ledger: DeepJobLedgerService,
    private readonly jobs: ResearchJobRepository,
    private readonly sources: ResearchJobSourceRepository,
    private readonly reads: PlatformReadService,
    private readonly spend: ResearchSpendService,
  ) {}

  /** Runs one slice of the option; null when the job has none or it has nothing left to do. */
  async turn(
    context: DeepJobSliceContext,
    reason: DeepJobStopReason,
  ): Promise<DeepJobStepResult | null> {
    const { job } = context;
    const cap = this.ledger.appliesTo(job) ? optionCapsOf(job.optionCaps).get(LINE) : undefined;
    const planned = plannedUnitsOf(job.optionCaps, LINE);
    if (cap === undefined || planned === 0 || !DEEP_VIDEO_AFTER.has(reason)) {
      return null;
    }
    const state = planStateOf(job.planState);
    const work = optionWorkOf(state, LINE);
    if (work.ended) {
      return null;
    }
    if (work.started === 0) {
      return this.schedule(context, state, planned);
    }
    const url = work.units.at(0)?.queries.at(0)?.query;
    return url === undefined
      ? null
      : this.readOne(context, { url, share: Math.floor(Number(cap) / planned), state, work });
  }

  /** The videos are chosen once and saved before the first is paid for. */
  private async schedule(
    context: DeepJobSliceContext,
    state: DeepJobPlanState,
    planned: number,
  ): Promise<DeepJobStepResult> {
    const urls = await this.sources.unreadVideos(context.job.id, DEEP_VIDEO_HOSTS, planned);
    const units = urls.map((query) => [{ query, language: null }]);
    return this.save(context, withUnits(state, LINE, units), {});
  }

  private async readOne(
    context: DeepJobSliceContext,
    unit: { url: string; share: number; state: DeepJobPlanState; work: DeepJobOptionWork },
  ): Promise<DeepJobStepResult> {
    const { url, share, state, work } = unit;
    const job = { ...context.job, leaseToken: context.leaseToken };
    const sourceId = await this.sources.idOfUrl(job.id, url);
    if (sourceId === null) {
      return this.save(context, this.after(state, work, false), {});
    }
    const operationId = `${DEEP_VIDEO_OPERATION_PREFIX}${sourceId}`;
    const left = Number(
      (optionCapsOf(job.optionCaps).get(LINE) ?? 0n) -
        ((await this.charges.optionUsageOf(job.id)).get(LINE) ?? 0n),
    );
    const budget = Math.min(share, left);
    const held =
      budget > 0
        ? await this.ledger.open(job, operationId, budget, LINE)
        : DeepJobHoldResult.NO_ROOM;
    if (held === DeepJobHoldResult.NO_ROOM) {
      // The option's money is used: what was not tried leaves the count.
      const over = { ...work, units: [], ended: true };
      return this.save(context, withOptionWork(state, LINE, over), {});
    }
    // A read a crashed worker had already asked for is never paid for twice.
    const read =
      held === DeepJobHoldResult.HELD ? await this.transcriptOf(job, sourceId, url, budget) : null;
    if (read !== null) {
      await this.book(job, operationId, read);
    }
    const page = read?.page ?? null;
    return this.save(context, this.after(state, work, page !== null), {
      sourceId,
      page,
      costMicroUsd: read?.costMicroUsd ?? 0,
    });
  }

  private async transcriptOf(
    job: { id: string; userId: string },
    sourceId: string,
    url: string,
    budgetMicroUsd: number,
  ): Promise<DeepVideoRead> {
    const scope: SpendScope = { userId: job.userId, tally: [], closed: false };
    try {
      const answer = await this.spend.runInScope(scope, () =>
        this.reads.read(job.id, url, PlatformContentKind.VIDEO, undefined, budgetMicroUsd),
      );
      const record = answer.record === null ? null : normalizeRecord(answer.record);
      const found = record !== null && hasPageText(record) ? platformRecordPage(record) : null;
      const page =
        found === null
          ? null
          : {
              id: sourceId,
              title: found.title,
              snippet: found.excerpt,
              contentHash: found.contentHash,
              readRoute: found.route,
            };
      return { page, costMicroUsd: Math.max(0, answer.costMicroUsd), unanswered: false };
    } catch (error) {
      this.logger.warn(
        `research.deep video read failed job=${job.id}: ${describeErrorForLog(error)}`,
      );
      return { page: null, costMicroUsd: 0, unanswered: true };
    } finally {
      scope.closed = true;
    }
  }

  /** The owner pays only for words that arrived; anything else is the platform's to carry. */
  private async book(
    job: DeepJobSliceContext['job'],
    operationId: string,
    read: DeepVideoRead,
  ): Promise<void> {
    if (read.page !== null) {
      this.spend.runOnLedger(() =>
        this.spend.recordCost(job.userId, ResearchSpendKind.PLATFORM, read.costMicroUsd, 'VENDOR'),
      );
      await this.ledger.settle(job, operationId, read.costMicroUsd);
    } else if (read.unanswered || read.costMicroUsd > 0) {
      await this.ledger.unknown(job, operationId, read.unanswered ? null : read.costMicroUsd);
    } else {
      await this.ledger.release(job, operationId);
    }
  }

  private after(state: DeepJobPlanState, work: DeepJobOptionWork, done: boolean): DeepJobPlanState {
    const units = work.units.slice(1);
    return withOptionWork(state, LINE, {
      ...work,
      units,
      done: work.done + (done ? 1 : 0),
      failed: work.failed + (done ? 0 : 1),
      ended: units.length === 0,
    });
  }

  private async save(
    context: DeepJobSliceContext,
    planState: DeepJobPlanState,
    result: { sourceId?: string; page?: DeepJobReadPage | null; costMicroUsd?: number },
  ): Promise<DeepJobStepResult> {
    const { sourceId, page = null, costMicroUsd = 0 } = result;
    const read = page === null ? 0 : 1;
    const saved = await this.jobs.checkpoint({
      jobId: context.job.id,
      leaseToken: context.leaseToken,
      leaseUntil: sliceLeaseUntil(context),
      planState,
      add: { pagesRead: read, pagesAttempted: read, vendorCostMicroUsd: costMicroUsd },
      ...(sourceId === undefined ? {} : { triedSourceIds: [sourceId] }),
      ...(page === null ? {} : { readPages: [page] }),
    });
    return saved === null ? { step: DeepJobStep.LOST } : { step: DeepJobStep.CONTINUE, job: saved };
  }
}
