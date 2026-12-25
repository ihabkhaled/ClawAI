import { randomUUID } from 'node:crypto';

import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, HighlightTiktokPrivacy } from '@claw/shared-types';

import { AppConfig } from '../../../../app/config/app.config';
import {
  HighlightTiktokPostStatus,
  HighlightYoutubeAccountStatus,
} from '../../../../generated/prisma';
import { HIGHLIGHT_MEDIA_URL_PREFIX } from '../../delivery/constants/highlight-delivery.constants';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HIGHLIGHT_SCHEDULE_MS_PER_MINUTE } from '../../youtube/constants/highlight-youtube-upload.constants';
import { HighlightTiktokHoldAdapter } from '../adapters/highlight-tiktok-hold.adapter';
import { HighlightTiktokClient } from '../clients/highlight-tiktok.client';
import {
  HIGHLIGHT_TIKTOK_POST_LEASE_MS,
  HIGHLIGHT_TIKTOK_RETRYABLE_ERRORS,
  HIGHLIGHT_TIKTOK_TIMINGS,
  HIGHLIGHT_TIKTOK_UNAUDITED_ERROR,
} from '../constants/highlight-tiktok.constants';
import { HighlightTiktokResultKind } from '../enums/highlight-tiktok-result-kind.enum';
import { HighlightTiktokAccountRepository } from '../repositories/highlight-tiktok-account.repository';
import { HighlightTiktokPostRepository } from '../repositories/highlight-tiktok-post.repository';
import type {
  HighlightTiktokClock,
  HighlightTiktokCreator,
  HighlightTiktokGate,
  HighlightTiktokPostRow,
  HighlightTiktokResult,
  HighlightTiktokSendContext,
  HighlightTiktokTimings,
} from '../types/highlight-tiktok.types';
import { highlightTiktokLimits } from '../utilities/highlight-tiktok-limits.utility';
import { signHighlightTiktokPullToken } from '../utilities/highlight-tiktok-pull-token.utility';
import { HighlightTiktokAppService } from './highlight-tiktok-app.service';
import { HighlightTiktokGateService } from './highlight-tiktok-gate.service';
import { HighlightTiktokTokenService } from './highlight-tiktok-token.service';

/**
 * Sends one due post per account, never twice. The row says that TikTok is being asked BEFORE it is
 * asked; from then on only TikTok's own refusal allows another try. No answer means the outcome is
 * unknown and the post is never sent again.
 */
@Injectable()
export class HighlightTiktokSenderService {
  private readonly logger = new Logger(HighlightTiktokSenderService.name);
  private readonly owner = `tiktok-${String(process.pid)}-${randomUUID()}`;

  constructor(
    private readonly posts: HighlightTiktokPostRepository,
    private readonly accounts: HighlightTiktokAccountRepository,
    private readonly access: HighlightAccessService,
    private readonly tokens: HighlightTiktokTokenService,
    private readonly client: HighlightTiktokClient,
    private readonly holds: HighlightTiktokHoldAdapter,
    private readonly gate: HighlightTiktokGateService,
    private readonly app: HighlightTiktokAppService,
    @Inject(HIGHLIGHT_TIKTOK_TIMINGS) private readonly timings: HighlightTiktokTimings,
  ) {}

  /** How many posts TikTok was asked to make (0 or 1). */
  async sendDue(
    openId: string,
    gate: HighlightTiktokGate,
    clock: HighlightTiktokClock,
  ): Promise<number> {
    const post = await this.claimHead(openId, clock);
    if (post === null) return 0;
    const context: HighlightTiktokSendContext = {
      post,
      gate,
      clock,
      fence: { id: post.id, generation: post.generation, owner: this.owner },
    };
    const accessToken = await this.ready(context);
    return accessToken === null ? 0 : this.send(context, accessToken);
  }

  /** The earliest waiting post, when it is due and its account is free. */
  private claimHead(
    openId: string,
    clock: HighlightTiktokClock,
  ): Promise<HighlightTiktokPostRow | null> {
    return this.posts.withAccountLock(openId, async (db) => {
      const now = clock();
      const head = (await this.posts.queued(db, openId)).find((post) => post.heldAt !== null);
      if (head === undefined || head.publishAt > now || head.accountId === null) return null;
      const account = await this.accounts.findById(head.accountId);
      if (account?.status !== HighlightYoutubeAccountStatus.ACTIVE) return null;
      // One init a minute per account, and never two at once.
      if (await this.posts.isBusy(db, openId, now, HIGHLIGHT_SCHEDULE_MS_PER_MINUTE)) return null;
      const lease = new Date(now.getTime() + HIGHLIGHT_TIKTOK_POST_LEASE_MS);
      const claimed = await this.posts.claim(db, head, this.owner, lease);
      return claimed ? { ...head, generation: head.generation + 1 } : null;
    });
  }

  /** Everything checked again at send time. Null: the post was failed or put back. */
  private async ready(context: HighlightTiktokSendContext): Promise<string | null> {
    const { post } = context;
    if (!(await this.allowed(context))) return null;
    if (!(await this.holds.has(post.id))) {
      await this.fail(context, HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
      return null;
    }
    const token = await this.tokens.accessToken(String(post.accountId));
    if (token.kind !== HighlightTiktokResultKind.OK) {
      await this.later(context);
      return null;
    }
    const creator = await this.client.creatorInfo(token.value);
    if (creator.kind !== HighlightTiktokResultKind.OK) {
      this.tokens.forget(String(post.accountId));
      await this.later(context);
      return null;
    }
    const refusal = this.refusal(context, creator.value);
    if (refusal !== null) {
      await this.fail(context, refusal);
      return null;
    }
    // Switched off while TikTok was answering: the post waits, it did not fail.
    if ((await this.gate.openGate()) !== null) return token.value;
    await this.hold(context);
    return null;
  }

  /** The owner may still post. A refusal because the feature is switched off only holds the post. */
  private async allowed(context: HighlightTiktokSendContext): Promise<boolean> {
    try {
      await this.access.requireNewWork(context.post.userId, { alreadyQueued: true });
      return true;
    } catch (error: unknown) {
      if (!(error instanceof ForbiddenException)) await this.later(context);
      else if ((await this.gate.openGate()) === null) await this.hold(context);
      else await this.fail(context, HighlightErrorCode.HIGHLIGHT_PLAN_NOT_ALLOWED);
      return false;
    }
  }

  private refusal(
    { post, gate }: HighlightTiktokSendContext,
    creator: HighlightTiktokCreator,
  ): HighlightErrorCode | null {
    const isPrivate = post.privacyLevel === String(HighlightTiktokPrivacy.SELF_ONLY);
    if (!creator.privacyOptions.includes(post.privacyLevel)) {
      return HighlightErrorCode.HIGHLIGHT_TIKTOK_PRIVACY_NOT_ALLOWED;
    }
    if (!gate.credentials.audited && !isPrivate) {
      return HighlightErrorCode.HIGHLIGHT_TIKTOK_UNAUDITED_PRIVATE_ONLY;
    }
    return Math.ceil(post.durationMs / 1000) > creator.maxVideoDurationSeconds
      ? HighlightErrorCode.HIGHLIGHT_TIKTOK_CLIP_TOO_LONG
      : null;
  }

  private async send(context: HighlightTiktokSendContext, accessToken: string): Promise<number> {
    const { post, gate, clock, fence } = context;
    const now = clock();
    const limits = highlightTiktokLimits(gate.policy);
    const attempt = post.attempts + 1;
    const sendId = `${post.id}:${String(attempt)}`;
    const pullExpiresAt = new Date(
      now.getTime() + limits.pullUrlMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE,
    );
    const asking = await this.posts.markAsking(
      fence,
      { initStartedAt: now, attempts: attempt, pullExpiresAt },
      { id: sendId, openId: post.openId, sentAt: now },
    );
    if (!asking) {
      // Cancelled, disconnected or deleted meanwhile: TikTok is not asked, the next tick cancels.
      await this.hold(context);
      return 0;
    }
    const token = signHighlightTiktokPullToken(AppConfig.jwtSecret(), {
      postId: post.id,
      attempt,
      expiresAtMs: pullExpiresAt.getTime(),
    });
    const answer = await this.client.initPost(accessToken, {
      title: post.title,
      privacyLevel: post.privacyLevel,
      allowComment: post.allowComment,
      allowDuet: post.allowDuet,
      allowStitch: post.allowStitch,
      yourBrand: post.yourBrand,
      brandedContent: post.brandedContent,
      videoUrl: `https://${AppConfig.get().CLAW_HOSTNAME}${HIGHLIGHT_MEDIA_URL_PREFIX}${token}`,
    });
    // Refused outright: nothing was created, so it counts against neither limit.
    if (answer.kind === HighlightTiktokResultKind.REFUSED) await this.posts.forgetSend(sendId);
    await this.record(context, attempt, answer);
    return 1;
  }

  private async record(
    context: HighlightTiktokSendContext,
    attempt: number,
    answer: HighlightTiktokResult<string>,
  ): Promise<void> {
    const { post, gate, clock, fence } = context;
    const released = { leaseOwner: null, leaseExpiresAt: null };
    if (answer.kind === HighlightTiktokResultKind.OK) {
      await this.posts.fenced(fence, {
        ...released,
        status: HighlightTiktokPostStatus.PROCESSING,
        publishId: answer.value,
        nextAttemptAt: new Date(clock().getTime() + this.timings.statusPollMs),
      });
      return;
    }
    if (answer.kind === HighlightTiktokResultKind.UNKNOWN) {
      this.logger.warn(`post ${post.id}: TikTok gave no answer; it will not be sent again`);
      await this.posts.fenced(fence, {
        ...released,
        status: HighlightTiktokPostStatus.OUTCOME_UNKNOWN,
        errorCode: HighlightErrorCode.HIGHLIGHT_TIKTOK_OUTCOME_UNKNOWN,
      });
      return;
    }
    this.logger.warn(`post ${post.id}: TikTok refused it (${answer.code})`);
    if (answer.code === 'access_token_invalid') this.tokens.forget(String(post.accountId));
    if (answer.code === HIGHLIGHT_TIKTOK_UNAUDITED_ERROR) {
      // The post's own result first: a failure to turn the switch off must not leave it looking sent.
      await this.fail(
        context,
        HighlightErrorCode.HIGHLIGHT_TIKTOK_UNAUDITED_PRIVATE_ONLY,
        answer.code,
      );
      await this.app.markUnaudited();
      return;
    }
    const { maxAttempts } = highlightTiktokLimits(gate.policy);
    if (HIGHLIGHT_TIKTOK_RETRYABLE_ERRORS.has(answer.code) && attempt < maxAttempts) {
      await this.later(context);
      return;
    }
    await this.fail(context, HighlightErrorCode.HIGHLIGHT_TIKTOK_POST_FAILED, answer.code);
  }

  /** Back in the queue after a wait. Bounded by the attempts and by how long a file is held. */
  private async later(context: HighlightTiktokSendContext): Promise<void> {
    const { retryDelayMinutes } = highlightTiktokLimits(context.gate.policy);
    const delayMs = retryDelayMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE;
    await this.hold(context, new Date(context.clock().getTime() + delayMs));
  }

  /** Back in the queue, at the same time unless a new one is given. */
  private async hold({ fence }: HighlightTiktokSendContext, publishAt?: Date): Promise<void> {
    await this.posts.fenced(fence, {
      status: HighlightTiktokPostStatus.QUEUED,
      initStartedAt: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      ...(publishAt === undefined ? {} : { publishAt }),
    });
  }

  private async fail(
    { fence }: HighlightTiktokSendContext,
    errorCode: HighlightErrorCode,
    failReason: string | null = null,
  ): Promise<void> {
    await this.posts.fenced(fence, {
      status: HighlightTiktokPostStatus.FAILED,
      errorCode,
      failReason,
      activeKey: null,
      leaseOwner: null,
      leaseExpiresAt: null,
    });
  }
}
