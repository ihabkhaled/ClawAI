import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { DeepResearchReportOutcome } from '@claw/shared-types';

import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { DeepJobHandoverManager } from '../managers/deep-job-handover.manager';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { withoutUnknownCitations, wordCountOf } from '../utilities/deep-evidence.utility';
import { DEEP_WRITEBACK_REFUSED_CODE as WRITEBACK_REFUSED_CODE } from '../constants/deep-planner.constants';
import { DEEP_PRICE_POLICY_UNKNOWN_CODE } from '../constants/deep-price-policy.constants';
import { DeepReportSaveResult } from '../enums/deep-report-save-result.enum';
import { stopReasonOf } from '../utilities/deep-stop-reason.utility';
import { implementsPricePolicy } from '../utilities/deep-price-policy.utility';
import { DeepJobEnder } from './deep-job-ender';
import { DeepJobNoticeService } from './deep-job-notice.service';
import { DeepPlannerLimitsService } from './deep-planner-limits.service';
import type { DeepReportWritebackAnswer, DeepReportWritebackDto } from '../dto/deep-job-report.dto';

/**
 * The report writer's answer. The first WRITTEN answer wins; a repeat changes nothing and says so. A report that
 * arrives after the window replaces the source-list-only result once. Every citation of a source that was never
 * numbered is removed before the text is stored. FAILED ends a waiting job with its source list and notes at once.
 * Another user's job is a 404, whatever the state. A job of a price rule this image does not run is a 503: the writer
 * keeps its report and sends it again, while a 4xx would make it mark the job done and lose the text.
 */
@Injectable()
export class DeepJobReportWritebackService {
  private readonly logger = new Logger(DeepJobReportWritebackService.name);

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly evidence: ResearchJobEvidenceRepository,
    private readonly handover: DeepJobHandoverManager,
    private readonly planner: DeepPlannerLimitsService,
    @Optional() private readonly ender?: DeepJobEnder,
    @Optional() private readonly notices?: DeepJobNoticeService,
  ) {}

  async apply(jobId: string, body: DeepReportWritebackDto): Promise<DeepReportWritebackAnswer> {
    const job = await this.jobs.findOwned(jobId, body.userId);
    if (job?.deletedAt !== null) {
      throw new EntityNotFoundException('ResearchJob', jobId);
    }
    if (!implementsPricePolicy(job.pricePolicyVersion)) {
      throw new BusinessException(
        'research.deep.report_refused',
        DEEP_PRICE_POLICY_UNKNOWN_CODE,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (body.outcome === DeepResearchReportOutcome.FAILED) {
      const ended = await this.handover.endWithoutReport(job.id);
      return this.answer(job.id, !ended ? job.status : 'COMPLETED_PARTIAL', ended);
    }
    return this.written(job.id, body);
  }

  private async written(
    jobId: string,
    body: DeepReportWritebackDto,
  ): Promise<DeepReportWritebackAnswer> {
    const markdown = await this.cleanedText(jobId, body);
    const result = await this.evidence.saveReport({
      id: jobId,
      markdown,
      provider: body.provider ?? null,
      model: body.model ?? null,
      wordCount: wordCountOf(markdown),
      partial: body.partial === true,
      now: new Date(),
    });
    if (result === DeepReportSaveResult.WRONG_STATE) {
      throw this.refused('the job is not waiting for a report');
    }
    return this.afterSave(jobId, result);
  }

  private async afterSave(
    jobId: string,
    result: DeepReportSaveResult,
  ): Promise<DeepReportWritebackAnswer> {
    const applied = result === DeepReportSaveResult.APPLIED || result === DeepReportSaveResult.LATE;
    const job = await this.jobs.findById(jobId);
    if (applied) {
      this.logger.log(`research.deep report saved job=${jobId} result=${result}`);
      // A late report was already announced when the job ended without it (one notice per job).
      if (job !== null && result === DeepReportSaveResult.APPLIED) {
        this.notices?.notifyInBackground(job, job.status, stopReasonOf(job.stopReason));
      }
      await this.ender?.ended(jobId, result === DeepReportSaveResult.APPLIED);
    }
    return this.answer(jobId, job?.status ?? 'COMPLETED', applied);
  }

  /** The text within the size limit, with every citation of a source that was never numbered removed. */
  private async cleanedText(jobId: string, body: DeepReportWritebackDto): Promise<string> {
    const limits = this.planner.current();
    const raw = body.markdown?.trim() ?? '';
    if (raw === '' || raw.length > limits.reportMaxChars) {
      throw this.refused('the report text is empty or too long');
    }
    return withoutUnknownCitations(raw, new Set(await this.evidence.citationNumbers(jobId)));
  }

  private answer(jobId: string, status: string, applied: boolean): DeepReportWritebackAnswer {
    return { jobId, status, applied };
  }

  private refused(reason: string): BusinessException {
    return new BusinessException(
      'research.deep.report_refused',
      WRITEBACK_REFUSED_CODE,
      HttpStatus.CONFLICT,
      { reason },
    );
  }
}
