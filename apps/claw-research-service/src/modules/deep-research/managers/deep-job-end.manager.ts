import { Injectable, Logger } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepJobEventsService } from '../services/deep-job-events.service';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';

/**
 * What every way a job can end does once its final row is saved: tell the bus it finished, then settle its
 * count and price. Finalize (done, stopped, cancelled), a cancel of a WRITING job and the report write-back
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
  ) {}

  async ended(jobId: string): Promise<void> {
    try {
      const job = await this.jobs.findById(jobId);
      if (job === null) {
        return;
      }
      this.events.finished(job);
      await this.settlement.settle(jobId);
    } catch (error) {
      this.logger.warn(
        `research.deep end handling failed job=${jobId}: ${describeErrorForLog(error)}`,
      );
    }
  }
}
