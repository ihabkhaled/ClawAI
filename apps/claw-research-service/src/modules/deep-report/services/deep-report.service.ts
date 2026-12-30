import { HttpStatus, Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { withoutNul } from '../../../common/utilities/without-nul.utility';
import { ResearchJobRepository } from '../../deep-research/repositories/research-job.repository';
import { readDeepPlannerLimits } from '../../deep-research/utilities/deep-planner-limits.utility';
import { deepReportSettings } from '../../tunable-settings/settings/deep-report.settings';
import {
  DEEP_REPORT_EDIT_CONFLICT_CODE,
  DEEP_REPORT_EDIT_CONFLICT_KEY,
  DEEP_REPORT_TOO_LONG_CODE,
  DEEP_REPORT_TOO_LONG_KEY,
  DEEP_REPORT_TOO_MANY_VERSIONS_CODE,
  DEEP_REPORT_TOO_MANY_VERSIONS_KEY,
} from '../constants/deep-report.constants';
import { DeepReportRepository } from '../repositories/deep-report.repository';
import { ownedReportJob } from '../utilities/report-job.utility';
import type { SaveReportDto } from '../dto/deep-report.dto';
import type { ReportVersionView, ReportView } from '../types/deep-report.types';

/** The owner's report: read the current version, save an edit as a new version, read an older one. */
@Injectable()
export class DeepReportService {
  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly reports: DeepReportRepository,
    private readonly reader: CachedSettingsReader,
  ) {}

  async view(userId: string, id: string): Promise<ReportView> {
    const job = await ownedReportJob(this.jobs, userId, id);
    const current = await this.markdownOf(job.id, job.reportRevision, job.reportMarkdown);
    return {
      revision: job.reportRevision,
      markdown: current,
      versions: await this.reports.listRevisions(job.id),
      translationEnabled: this.reader.get(deepReportSettings.translationEnabled),
    };
  }

  async revision(userId: string, id: string, revision: number): Promise<ReportVersionView> {
    const job = await ownedReportJob(this.jobs, userId, id);
    return { revision, markdown: await this.markdownOf(job.id, revision, job.reportMarkdown) };
  }

  /** The written report is never overwritten: it decides the job's price and stays version 0. */
  async save(userId: string, id: string, dto: SaveReportDto): Promise<ReportView> {
    const job = await ownedReportJob(this.jobs, userId, id);
    const markdown = withoutNul(dto.markdown);
    if (markdown.length > readDeepPlannerLimits(this.reader).reportMaxChars) {
      throw new BusinessException(
        DEEP_REPORT_TOO_LONG_KEY,
        DEEP_REPORT_TOO_LONG_CODE,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (job.reportRevision >= this.reader.get(deepReportSettings.maxRevisions)) {
      throw new BusinessException(
        DEEP_REPORT_TOO_MANY_VERSIONS_KEY,
        DEEP_REPORT_TOO_MANY_VERSIONS_CODE,
        HttpStatus.CONFLICT,
      );
    }
    const saved = await this.reports.saveRevision({
      jobId: job.id,
      userId,
      baseRevision: dto.baseRevision,
      markdown,
    });
    if (!saved) {
      throw new BusinessException(
        DEEP_REPORT_EDIT_CONFLICT_KEY,
        DEEP_REPORT_EDIT_CONFLICT_CODE,
        HttpStatus.CONFLICT,
      );
    }
    return this.view(userId, id);
  }

  private async markdownOf(jobId: string, revision: number, written: string): Promise<string> {
    if (revision === 0) {
      return written;
    }
    const row = await this.reports.findRevision(jobId, revision);
    if (row === null) {
      throw new EntityNotFoundException('ResearchReportRevision', String(revision));
    }
    return row.markdown;
  }
}
