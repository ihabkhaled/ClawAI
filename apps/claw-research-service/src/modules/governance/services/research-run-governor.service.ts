import { Injectable, Logger, Optional } from '@nestjs/common';

import { ResearchRunStatus } from '../../../common/enums/research-run-status.enum';
import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import { ResearchRunMetricOutcome } from '../../metrics/enums/research-metric-outcome.enum';
import { depthLimitWarnings } from '../utilities/depth-limit-warning.utility';
import { ResearchCostEntryRepository } from '../repositories/research-cost-entry.repository';
import { totalsOf } from '../utilities/spend-cost.utility';
import { ResearchAdmissionService } from './research-admission.service';
import { ResearchGovernanceSettingsService } from './research-governance-settings.service';
import { ResearchSpendService } from './research-spend.service';
import type { ResearchRun } from '../../../generated/prisma';
import type { ExecuteResearchDto } from '../../research/dto/execute-research.dto';
import type {
  ResearchAdmission,
  ResearchRunGrant,
  SpendScope,
  SpendTotals,
} from '../types/research-governance.types';

/**
 * Wraps one research run: admit its depth, collect what it spends, close its
 * ledger row and record its metrics. A bookkeeping failure never fails a run.
 */
@Injectable()
export class ResearchRunGovernorService {
  private readonly logger = new Logger(ResearchRunGovernorService.name);

  constructor(
    private readonly admission: ResearchAdmissionService,
    private readonly spend: ResearchSpendService,
    private readonly settings: ResearchGovernanceSettingsService,
    private readonly entries: ResearchCostEntryRepository,
    @Optional() private readonly metrics?: ResearchMetricsService,
  ) {}

  async govern(
    userId: string,
    runId: string,
    dto: ExecuteResearchDto,
    work: (grant: ResearchRunGrant) => Promise<ResearchRun>,
  ): Promise<ResearchRun> {
    const startedAt = Date.now();
    const admission = await this.admission.admit({ userId, runId, dto, now: new Date(startedAt) });
    const scope: SpendScope = { userId, tally: [], closed: false };
    let failed = true;
    try {
      const run = await this.spend.runInScope(scope, () => work(this.grantOf(dto, admission)));
      failed = run.status === ResearchRunStatus.FAILED;
      return run;
    } finally {
      const totals = await this.close(admission, scope, failed);
      this.report(runId, dto, admission, totals, failed, Date.now() - startedAt);
    }
  }

  /** The request the run executes: the same one, with the depth lowered when a bound said so. */
  private grantOf(dto: ExecuteResearchDto, admission: ResearchAdmission): ResearchRunGrant {
    const { effectiveDepth, reason, level } = admission;
    const lowered =
      dto.depth !== undefined && effectiveDepth !== null && effectiveDepth !== dto.depth;
    return {
      dto: lowered ? { ...dto, depth: effectiveDepth } : dto,
      budget: level === null ? null : { queries: level.queries, fetchTopN: level.pages },
      warnings: depthLimitWarnings(effectiveDepth, reason),
    };
  }

  private async close(
    admission: ResearchAdmission,
    scope: SpendScope,
    failed: boolean,
  ): Promise<SpendTotals> {
    const prices = (await this.settings.current()).settings.unitCosts;
    scope.closed = true;
    const totals = totalsOf(scope.tally, prices);
    if (admission.ledgerKey === null) {
      // The run's row could not be opened, but its calls were made: they go to the user's day
      // row so they are counted once. Not awaited: a slow ledger never delays the answer.
      if (scope.tally.length > 0) {
        void this.spend.addToDayRow(scope.userId, totals);
      }
      return totals;
    }
    try {
      await this.entries.closeRun({
        ledgerKey: admission.ledgerKey,
        failed,
        releaseDeep: failed && scope.tally.length === 0,
        completedAt: new Date(),
        ...totals,
      });
    } catch (error) {
      this.logger.warn(
        `research.cost ledger not closed key=${admission.ledgerKey}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
    return totals;
  }

  /** One line and the run metrics. Ids, enums and counts only. */
  private report(
    runId: string,
    dto: ExecuteResearchDto,
    admission: ResearchAdmission,
    totals: SpendTotals,
    failed: boolean,
    elapsedMs: number,
  ): void {
    this.metrics?.recordRun(
      dto.workflow,
      failed ? ResearchRunMetricOutcome.FAILED : ResearchRunMetricOutcome.COMPLETED,
      admission.effectiveDepth,
      elapsedMs,
    );
    if (admission.reason !== null) {
      this.metrics?.recordDepthLimited(admission.reason);
    }
    this.logger.log(
      `research.cost run=${runId} requested=${String(admission.requestedDepth)} depth=${String(admission.effectiveDepth)} ` +
        `limited=${admission.reason ?? 'no'} plan=${admission.planSlug ?? 'unread'} searches=${String(totals.searchCalls)} ` +
        `platforms=${String(totals.platformCalls)} fetches=${String(totals.pageFetches)} ` +
        `extracts=${String(totals.pageExtracts)} costMicroUsd=${String(totals.costMicroUsd)}`,
    );
  }
}
