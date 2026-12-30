import { Injectable, Logger, Optional } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import { outcomeOf } from '../utilities/deep-job-outcome.utility';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepJobEventsService } from '../services/deep-job-events.service';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { DeepReuseService } from '../services/deep-reuse.service';

/**
 * What every way a job can end does once its final row is saved: audit its end and count it for K3 (once), then
 * settle its count and price. Finalize (done, stopped, cancelled), a cancel of a WRITING job and the report write-back
 * all call this one method, so no end path can skip the settlement. It never throws: a settlement that
 * could not be sent stays owed and the retry loop sends it.
 */
@Injectable()
export class DeepJobEndManager {
  private readonly logger = new Logger(DeepJobEndManager.name);

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly settlement: DeepJobSettlementService,
    private readonly events: DeepJobEventsService,
    @Optional() private readonly metrics?: ResearchMetricsService,
    @Optional() private readonly reuse?: DeepReuseService,
  ) {}

  async ended(jobId: string, first = true): Promise<void> {
    try {
      const job = await this.jobs.findById(jobId);
      if (job === null) {
        return;
      }
      if (first) {
        this.events.finished(job);
        // K3 counts every job that ends, whichever path ended it (finalize, a cancel of a WRITING job, the write-back).
        this.metrics?.recordDeepJob(outcomeOf(job.status));
      }
      await this.settlement.settle(jobId);
      await this.reuse?.publish(jobId);
    } catch (error) {
      this.logger.warn(
        `research.deep end handling failed job=${jobId}: ${describeErrorForLog(error)}`,
      );
    }
  }
}
