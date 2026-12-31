import { HttpStatus, Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { BusinessException } from '../../../common/errors/business.exception';
import {
  DEEP_JOB_NOT_READY_CODE,
  DEEP_JOB_NOT_READY_MESSAGE_KEY,
} from '../../deep-research/constants/deep-research.constants';
import {
  DEEP_SHARE_NOT_FOUND_CODE,
  DEEP_SHARE_NOT_FOUND_MESSAGE_KEY,
} from '../../deep-research/constants/deep-share.constants';
import { DeepShareOwnerClient } from '../../deep-research/clients/deep-share-owner.client';
import { ResearchJobShareRepository } from '../../deep-research/repositories/research-job-share.repository';
import { FINISHED_JOB_STATUSES } from '../../deep-research/utilities/deep-job-queries.utility';
import { findLiveShare } from '../../deep-research/utilities/deep-share-link.utility';
import { publicReportTextOf } from '../../deep-research/utilities/deep-share.utility';
import { deepShareSettings } from '../../tunable-settings/settings/deep-share.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { DeepReportTranslationService } from './deep-report-translation.service';
import type { ReportTranslationJob, ReportTranslationView } from '../types/deep-report.types';

/**
 * A shared report in another language, for a SIGNED-IN reader. The link is checked on every call, the translation is
 * the one stored for that version (the owner's and every reader's), and the asker's own day limit is counted.
 */
@Injectable()
export class SharedReportTranslationService {
  constructor(
    private readonly shares: ResearchJobShareRepository,
    private readonly translations: DeepReportTranslationService,
    private readonly reader: CachedSettingsReader,
    private readonly owners: DeepShareOwnerClient,
  ) {}

  async request(userId: string, token: string, locale: string): Promise<ReportTranslationView> {
    const job = await this.sharedJob(token);
    return this.publicView(await this.translations.start(userId, job, locale));
  }

  /** Reads only: it never starts a translation, so a page may ask as often as the link throttle lets it. */
  async status(token: string, locale: string): Promise<ReportTranslationView> {
    const job = await this.sharedJob(token);
    return this.publicView(await this.translations.saved(job, locale));
  }

  private publicView(view: ReportTranslationView): ReportTranslationView {
    return {
      ...view,
      markdown: view.markdown === null ? null : publicReportTextOf(view.markdown),
    };
  }

  private async sharedJob(token: string): Promise<ReportTranslationJob> {
    const isOn = readResearchSetting(this.reader, deepShareSettings.shareEnabled);
    const live = await findLiveShare(this.shares, this.owners, token, isOn);
    if (live === null) {
      throw new BusinessException(
        DEEP_SHARE_NOT_FOUND_MESSAGE_KEY,
        DEEP_SHARE_NOT_FOUND_CODE,
        HttpStatus.NOT_FOUND,
      );
    }
    const { jobId, job } = live.found;
    const { reportMarkdown } = job;
    if (
      reportMarkdown === null ||
      reportMarkdown === '' ||
      !FINISHED_JOB_STATUSES.includes(job.status)
    ) {
      throw new BusinessException(
        DEEP_JOB_NOT_READY_MESSAGE_KEY,
        DEEP_JOB_NOT_READY_CODE,
        HttpStatus.CONFLICT,
      );
    }
    return { id: jobId, userId: job.userId, reportRevision: job.reportRevision, reportMarkdown };
  }
}
