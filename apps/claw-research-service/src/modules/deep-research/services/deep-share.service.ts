import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import {
  DEEP_SHARE_NOT_FOUND_CODE,
  DEEP_SHARE_NOT_FOUND_MESSAGE_KEY,
  DEEP_SHARE_NOT_SHARED,
  DEEP_SHARE_TOKEN_PATTERN,
} from '../constants/deep-share.constants';
import { DeepShareOwnerClient } from '../clients/deep-share-owner.client';
import { ResearchJobShareRepository } from '../repositories/research-job-share.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { deepReportSettings } from '../../tunable-settings/settings/deep-report.settings';
import { deepShareSettings } from '../../tunable-settings/settings/deep-share.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { readDeepJobRunLimits } from '../utilities/deep-job-run-limits.utility';
import { findLiveShare } from '../utilities/deep-share-link.utility';
import { DeepJobEventsService } from './deep-job-events.service';
import {
  hashShareToken,
  newShareToken,
  publicShareViewOf,
  shareEndOf,
  shareEndsAt,
} from '../utilities/deep-share.utility';
import type { ResearchJob, ResearchJobShare } from '../../../generated/prisma';
import type {
  DeepShareCreated,
  DeepShareJob,
  DeepSharePublicView,
  DeepShareStatus,
  DeepShareTakeDown,
} from '../types/deep-share.types';

/** The private live link of one job: its owner makes and stops it, anyone holding it reads. */
@Injectable()
export class DeepShareService {
  private readonly logger = new Logger(DeepShareService.name);

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly shares: ResearchJobShareRepository,
    private readonly events: DeepJobEventsService,
    private readonly owners: DeepShareOwnerClient,
    @Optional() private readonly reader?: CachedSettingsReader,
  ) {}

  async status(userId: string, jobId: string): Promise<DeepShareStatus> {
    const job = await this.owned(userId, jobId);
    const share = await this.shares.findByJob(job.id);
    if (share !== null) {
      return this.statusOf(job, share, new Date());
    }
    const blocked = await this.shares.isBlocked(job.id);
    return { ...DEEP_SHARE_NOT_SHARED, available: this.isOn() && !blocked };
  }

  /** A new link; an earlier one of this job stops working. */
  async create(userId: string, jobId: string, hours: number | null): Promise<DeepShareCreated> {
    if (!this.isOn()) {
      throw this.notFound();
    }
    const job = await this.owned(userId, jobId);
    if (await this.shares.isBlocked(job.id)) {
      throw this.notFound();
    }
    const now = new Date();
    const token = newShareToken();
    const share = await this.shares.replace(
      job.id,
      hashShareToken(token, AppConfig.get().ENCRYPTION_KEY),
      shareEndOf(hours, now),
      now,
    );
    this.logger.log(`create: deep research share ${share.id} for job ${job.id}`);
    return { ...this.statusOf(job, share, now), token };
  }

  async stop(userId: string, jobId: string): Promise<void> {
    const job = await this.owned(userId, jobId);
    await this.shares.deleteByJob(job.id);
    this.logger.log(`stop: deep research share of job ${job.id}`);
  }

  /** An administrator takes one job's link down for good, whoever owns the job. */
  async takeDownByJob(adminId: string, jobId: string): Promise<DeepShareTakeDown> {
    const result = await this.shares.takeDown(jobId, adminId);
    if (result.blocked) {
      this.events.shareTakenDown(adminId, jobId, result.removed);
    }
    return result;
  }

  /** The same from a reported link: its token is all a member of the public can send. */
  async takeDownByToken(adminId: string, token: string): Promise<DeepShareTakeDown> {
    const jobId = DEEP_SHARE_TOKEN_PATTERN.test(token)
      ? await this.shares.findJobIdByTokenHash(
          hashShareToken(token, AppConfig.get().ENCRYPTION_KEY),
        )
      : null;
    return jobId === null ? { removed: false, blocked: false } : this.takeDownByJob(adminId, jobId);
  }

  /** A suspended account keeps no public page. */
  async stopAllOf(userId: string): Promise<void> {
    const count = await this.shares.deleteByUser(userId);
    this.logger.log(`stopAllOf: ${String(count)} deep research share(s) removed`);
  }

  /** Read from the database every time, so a stop holds on every replica at once. */
  async read(token: string): Promise<DeepSharePublicView> {
    const live = await findLiveShare(this.shares, this.owners, token, this.isOn());
    if (live === null) {
      throw this.notFound();
    }
    const { found, end } = live;
    const rows = await this.shares.readSources(
      found.jobId,
      readDeepJobRunLimits(this.reader).sourcesShownLimit,
    );
    const reportMarkdown = await this.currentReport(found.jobId, found.job);
    return publicShareViewOf(
      { ...found.job, reportMarkdown },
      rows,
      end,
      this.reader?.get(deepReportSettings.translationEnabled) === true,
    );
  }

  /** The version the owner last saved. A missing version shows nothing, never the text it replaced. */
  private async currentReport(jobId: string, job: DeepShareJob): Promise<string | null> {
    return job.reportMarkdown === null || job.reportRevision === 0
      ? job.reportMarkdown
      : this.shares.readRevision(jobId, job.reportRevision);
  }

  private statusOf(job: ResearchJob, share: ResearchJobShare, now: Date): DeepShareStatus {
    const end = shareEndsAt(share.expiresAt, job.reportExpiresAt);
    return {
      available: this.isOn(),
      active: this.isOn() && (end === null || end > now),
      createdAt: share.createdAt.toISOString(),
      expiresAt: end?.toISOString() ?? null,
    };
  }

  private isOn(): boolean {
    return readResearchSetting(this.reader, deepShareSettings.shareEnabled);
  }

  /** Unknown, stopped, expired, removed and malformed are one answer. */
  private notFound(): BusinessException {
    return new BusinessException(
      DEEP_SHARE_NOT_FOUND_MESSAGE_KEY,
      DEEP_SHARE_NOT_FOUND_CODE,
      HttpStatus.NOT_FOUND,
    );
  }

  private async owned(userId: string, id: string): Promise<ResearchJob> {
    const job = await this.jobs.findOwned(id, userId);
    if (job === null) {
      throw new EntityNotFoundException('ResearchJob', id);
    }
    return job;
  }
}
