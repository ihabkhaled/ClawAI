import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightTiktokPostStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HIGHLIGHT_SCHEDULE_MS_PER_MINUTE } from '../../youtube/constants/highlight-youtube-upload.constants';
import { HighlightTiktokClient } from '../clients/highlight-tiktok.client';
import {
  HIGHLIGHT_TIKTOK_RETRYABLE_FAIL_REASONS,
  HIGHLIGHT_TIKTOK_TIMINGS,
} from '../constants/highlight-tiktok.constants';
import { HighlightTiktokResultKind } from '../enums/highlight-tiktok-result-kind.enum';
import { HighlightTiktokAccountRepository } from '../repositories/highlight-tiktok-account.repository';
import { HighlightTiktokPostRepository } from '../repositories/highlight-tiktok-post.repository';
import type {
  HighlightTiktokClock,
  HighlightTiktokLimitValues,
  HighlightTiktokPostRow,
  HighlightTiktokPostStatusAnswer,
  HighlightTiktokTimings,
} from '../types/highlight-tiktok.types';
import { highlightTiktokLimits } from '../utilities/highlight-tiktok-limits.utility';
import { HighlightTiktokTokenService } from './highlight-tiktok-token.service';

/** Asks TikTok what became of the posts it accepted. */
@Injectable()
export class HighlightTiktokStatusService {
  private readonly logger = new Logger(HighlightTiktokStatusService.name);

  constructor(
    private readonly posts: HighlightTiktokPostRepository,
    private readonly accounts: HighlightTiktokAccountRepository,
    private readonly tokens: HighlightTiktokTokenService,
    private readonly client: HighlightTiktokClient,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    @Inject(HIGHLIGHT_TIKTOK_TIMINGS) private readonly timings: HighlightTiktokTimings,
  ) {}

  async checkDue(clock: HighlightTiktokClock): Promise<void> {
    const due = await this.posts.dueStatusChecks(clock());
    if (due.length === 0) return;
    const limits = highlightTiktokLimits((await this.policy.active()).config);
    for (const post of due) {
      const now = clock();
      const next = new Date(now.getTime() + this.timings.statusPollMs);
      if (await this.posts.claimStatusCheck(post, now, next)) await this.check(post, limits, now);
    }
  }

  private async check(
    post: HighlightTiktokPostRow,
    limits: HighlightTiktokLimitValues,
    now: Date,
  ): Promise<void> {
    const waited = now.getTime() - (post.initStartedAt?.getTime() ?? 0);
    if (waited > limits.processingTimeoutHours * 60 * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE) {
      await this.posts.patchUnchanged(post, {
        status: HighlightTiktokPostStatus.OUTCOME_UNKNOWN,
        errorCode: HighlightErrorCode.HIGHLIGHT_TIKTOK_OUTCOME_UNKNOWN,
      });
      return;
    }
    if (post.accountId === null || post.publishId === null) return;
    const token = await this.tokens.accessToken(post.accountId);
    if (token.kind !== HighlightTiktokResultKind.OK) return;
    const answer = await this.client.postStatus(token.value, post.publishId);
    if (answer.kind !== HighlightTiktokResultKind.OK) return;
    if (answer.value.status === 'PUBLISH_COMPLETE') await this.published(post, answer.value, now);
    if (answer.value.status === 'FAILED') await this.failed(post, answer.value, limits, now);
  }

  private async published(
    post: HighlightTiktokPostRow,
    { postId }: HighlightTiktokPostStatusAnswer,
    now: Date,
  ): Promise<void> {
    await this.posts.patchUnchanged(post, {
      status: HighlightTiktokPostStatus.PUBLISHED,
      postId,
      publishedAt: now,
      errorCode: null,
      failReason: null,
    });
  }

  /** TikTok says nothing was published, so another try cannot post twice. */
  private async failed(
    post: HighlightTiktokPostRow,
    { failReason }: HighlightTiktokPostStatusAnswer,
    limits: HighlightTiktokLimitValues,
    now: Date,
  ): Promise<void> {
    this.logger.warn(`post ${post.id}: TikTok failed it (${failReason ?? 'no reason'})`);
    if (
      failReason !== null &&
      HIGHLIGHT_TIKTOK_RETRYABLE_FAIL_REASONS.has(failReason) &&
      post.attempts < limits.maxAttempts
    ) {
      const retryAt = now.getTime() + limits.retryDelayMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE;
      await this.posts.patchUnchanged(post, {
        status: HighlightTiktokPostStatus.QUEUED,
        publishAt: new Date(retryAt),
        publishId: null,
        nextAttemptAt: null,
        failReason,
      });
      return;
    }
    if (failReason === 'auth_removed' && post.accountId !== null) {
      this.tokens.forget(post.accountId);
      await this.accounts.requireReauth(post.accountId);
    }
    await this.posts.patchUnchanged(post, {
      status: HighlightTiktokPostStatus.FAILED,
      errorCode: HighlightErrorCode.HIGHLIGHT_TIKTOK_POST_FAILED,
      failReason,
      activeKey: null,
    });
  }
}
