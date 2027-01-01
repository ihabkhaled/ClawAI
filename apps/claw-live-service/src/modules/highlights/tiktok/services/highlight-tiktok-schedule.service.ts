import { Inject, Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightTiktokPostStatus } from '../../../../generated/prisma';
import { type PrismaSession } from '../../../../generated/prisma/client';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HIGHLIGHT_SCHEDULE_MS_PER_DAY } from '../../youtube/constants/highlight-youtube-upload.constants';
import { HighlightTiktokPostRepository } from '../repositories/highlight-tiktok-post.repository';
import type { HighlightTiktokPostRow } from '../types/highlight-tiktok.types';
import {
  highlightTiktokLimits,
  highlightTiktokPlanRules,
} from '../utilities/highlight-tiktok-limits.utility';
import { planHighlightTiktokTimes } from '../utilities/highlight-tiktok-plan.utility';

/**
 * Keeps one account's waiting posts within the rules after time passed or a post left the queue:
 * gives up posts held too long, then re-plans the rest (no burst after an outage, no gap over the
 * maximum after a cancel, never over the daily limit).
 */
@Injectable()
export class HighlightTiktokScheduleService {
  constructor(
    private readonly posts: HighlightTiktokPostRepository,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  async replan(openId: string, now: Date): Promise<void> {
    const limits = highlightTiktokLimits((await this.policy.active()).config);
    await this.posts.withAccountLock(openId, async (db) => {
      const waiting = await this.posts.queued(db, openId);
      const kept = await this.giveUpExpired(db, waiting, now);
      const since = new Date(now.getTime() - HIGHLIGHT_SCHEDULE_MS_PER_DAY);
      const planned = planHighlightTiktokTimes(
        kept,
        await this.posts.sentSince(db, openId, since),
        highlightTiktokPlanRules(limits),
        now,
      );
      for (const post of kept) {
        const time = planned.get(post.id);
        if (time !== undefined && time.getTime() !== post.publishAt.getTime()) {
          await this.posts.move(db, post, time);
        }
      }
    });
  }

  private async giveUpExpired(
    db: PrismaSession,
    waiting: readonly HighlightTiktokPostRow[],
    now: Date,
  ): Promise<HighlightTiktokPostRow[]> {
    const kept: HighlightTiktokPostRow[] = [];
    for (const post of waiting) {
      if (post.holdUntil > now) {
        kept.push(post);
      } else {
        await db.orm.public.HighlightTiktokPost.where({
          id: post.id,
          generation: post.generation,
          status: post.status,
        }).updateAndCount({
          status: HighlightTiktokPostStatus.FAILED,
          errorCode: HighlightErrorCode.HIGHLIGHT_TIKTOK_HOLD_EXPIRED,
          activeKey: null,
        });
      }
    }
    return kept;
  }
}
