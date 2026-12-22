import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import {
  HIGHLIGHT_PUBLICATION_PORT,
  HIGHLIGHT_TIKTOK_PORT,
  HIGHLIGHT_UPLOAD_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { PublicationPort } from '../../contracts/ports/highlight-publication.port';
import type { HighlightUploadPort } from '../../contracts/ports/highlight-upload.port';
import type { HighlightUserPurgePort } from '../../contracts/ports/highlight-user-purge.port';
import {
  HIGHLIGHT_DELETED_ACCOUNT_PREFIX,
  HIGHLIGHT_PURGE_BATCH,
  HIGHLIGHT_PURGE_MAX_ROUNDS,
} from '../constants/highlight-retention.constants';
import { HighlightPurgeRepository } from '../repositories/highlight-purge.repository';
import { HighlightJobPurgeService } from './highlight-job-purge.service';

/**
 * `user.deleted`, called by Live's DeletionService (the one subscriber). Every job in any status is
 * erased at once (the tombstone fences a worker still running it), then the Google grants are
 * revoked and the account's YouTube and TikTok rows removed, then what the jobs leave (refunds and token
 * holds deleted; rights, charge, tombstone and absorbed-cost rows kept without the user). Idempotent; it throws when something is left, so
 * the broker delivers the event again. The log never carries the account id.
 */
@Injectable()
export class HighlightUserPurgeService implements HighlightUserPurgePort {
  private readonly logger = new Logger(HighlightUserPurgeService.name);

  constructor(
    private readonly repository: HighlightPurgeRepository,
    private readonly purge: HighlightJobPurgeService,
    @Optional()
    @Inject(HIGHLIGHT_PUBLICATION_PORT)
    private readonly publications?: PublicationPort,
    @Optional()
    @Inject(HIGHLIGHT_UPLOAD_PORT)
    private readonly uploads?: HighlightUploadPort,
    @Optional()
    @Inject(HIGHLIGHT_TIKTOK_PORT)
    private readonly tiktok?: HighlightUserPurgePort,
  ) {}

  async purgeUser(userId: string): Promise<void> {
    const jobsGone = await this.purgeJobs(userId);
    const youtubeGone = await this.purgeYoutube(userId);
    const tiktokGone = await this.purgeTiktok(userId);
    const uploadsGone = await this.purgeUploads(userId);
    // Always, also when a step above failed: the next delivery finishes what is left.
    await this.repository.anonymiseUserRecords(
      userId,
      `${HIGHLIGHT_DELETED_ACCOUNT_PREFIX}${randomUUID()}`,
    );
    if (!jobsGone || !youtubeGone || !tiktokGone || !uploadsGone) {
      throw new Error('HIGHLIGHT_USER_PURGE_INCOMPLETE');
    }
  }

  /** The video files the account uploaded, whether or not a job took them (ADR-254). */
  private async purgeUploads(userId: string): Promise<boolean> {
    try {
      await this.uploads?.purgeUser(userId);
      return true;
    } catch {
      this.logger.error('account purge: uploaded video files were not removed');
      return false;
    }
  }

  private async purgeTiktok(userId: string): Promise<boolean> {
    try {
      await this.tiktok?.purgeUser(userId);
      return true;
    } catch {
      this.logger.error('account purge: TikTok data was not removed');
      return false;
    }
  }

  private async purgeJobs(userId: string): Promise<boolean> {
    const failed: string[] = [];
    for (let round = 0; round < HIGHLIGHT_PURGE_MAX_ROUNDS; round += 1) {
      const ids = await this.repository.listUserJobIds(userId, failed, HIGHLIGHT_PURGE_BATCH);
      if (ids.length === 0) return failed.length === 0;
      for (const jobId of ids) {
        if (!(await this.purgeOne(userId, jobId))) failed.push(jobId);
      }
    }
    return false;
  }

  private async purgeOne(userId: string, jobId: string): Promise<boolean> {
    try {
      await this.purge.erase(jobId, { userId });
      return true;
    } catch {
      this.logger.error(`account purge: job ${jobId} was not erased`);
      return false;
    }
  }

  /** A failed revoke keeps the rows: the token is needed to try again. */
  private async purgeYoutube(userId: string): Promise<boolean> {
    try {
      await this.publications?.purgeUser(userId);
      await this.repository.deleteUserYoutubeData(userId);
      return true;
    } catch {
      this.logger.error('account purge: YouTube data was not removed');
      return false;
    }
  }
}
