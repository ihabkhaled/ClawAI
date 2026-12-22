import { Injectable } from '@nestjs/common';

import { HighlightTiktokPostStatus } from '../../../../generated/prisma';
import type { HighlightTiktokPort } from '../../contracts/ports/highlight-tiktok.port';
import { HIGHLIGHT_TIKTOK_CANCEL_PASSES } from '../constants/highlight-tiktok.constants';
import { HighlightTiktokPostRepository } from '../repositories/highlight-tiktok-post.repository';
import type { HighlightTiktokCancelScope } from '../types/highlight-tiktok.types';
import { HighlightTiktokAccountService } from './highlight-tiktok-account.service';
import { HighlightTiktokReleaseService } from './highlight-tiktok-release.service';
import { HighlightTiktokScheduleService } from './highlight-tiktok-schedule.service';

/** TikTok publishing as the rest of the pipeline sees it. */
@Injectable()
export class HighlightTiktokPortService implements HighlightTiktokPort {
  constructor(
    private readonly accounts: HighlightTiktokAccountService,
    private readonly posts: HighlightTiktokPostRepository,
    private readonly schedules: HighlightTiktokScheduleService,
    private readonly release: HighlightTiktokReleaseService,
  ) {}

  cancelForJob(jobId: string): Promise<void> {
    return this.cancel({ jobId });
  }

  cancelForClip(clipId: string): Promise<void> {
    return this.cancel({ clipId });
  }

  purgeUser(userId: string): Promise<void> {
    return this.accounts.purgeUser(userId);
  }

  /**
   * Stops what TikTok was not asked about yet, and drops those files. A post already sent stays. A
   * tick may claim a post between the read and the write, so it is read again.
   */
  private async cancel(scope: HighlightTiktokCancelScope): Promise<void> {
    const openIds = new Set<string>();
    for (let pass = 0; pass < HIGHLIGHT_TIKTOK_CANCEL_PASSES; pass += 1) {
      const unsent = await this.posts.unsent(scope);
      if (unsent.length === 0) break;
      for (const post of unsent) {
        openIds.add(post.openId);
        await this.posts.patchUnchanged(post, {
          status: HighlightTiktokPostStatus.CANCELLED,
          activeKey: null,
          leaseOwner: null,
          leaseExpiresAt: null,
        });
      }
    }
    if (openIds.size === 0) return;
    const now = new Date();
    for (const openId of openIds) await this.schedules.replan(openId, now);
    await this.release.releaseDue(now);
  }
}
