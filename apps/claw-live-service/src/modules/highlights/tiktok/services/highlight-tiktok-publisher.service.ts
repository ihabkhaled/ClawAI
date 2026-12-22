import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { currentRoleRunsHighlightPublishing } from '../../../../common/utilities/live-role.utility';
import { HighlightTiktokPostStatus } from '../../../../generated/prisma';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';
import { HIGHLIGHT_SCHEDULE_MS_PER_DAY } from '../../youtube/constants/highlight-youtube-upload.constants';
import {
  HIGHLIGHT_TIKTOK_POST_LEASE_MS,
  HIGHLIGHT_TIKTOK_TIMINGS,
} from '../constants/highlight-tiktok.constants';
import { HighlightTiktokPostRepository } from '../repositories/highlight-tiktok-post.repository';
import type { HighlightTiktokClock, HighlightTiktokTimings } from '../types/highlight-tiktok.types';
import { highlightTiktokClock } from '../utilities/highlight-tiktok-clock.utility';
import { HighlightTiktokGateService } from './highlight-tiktok-gate.service';
import { HighlightTiktokReleaseService } from './highlight-tiktok-release.service';
import { HighlightTiktokScheduleService } from './highlight-tiktok-schedule.service';
import { HighlightTiktokSenderService } from './highlight-tiktok-sender.service';
import { HighlightTiktokStatusService } from './highlight-tiktok-status.service';

/**
 * The TikTok clock. TikTok has no scheduler, so this posts each held clip at its time. Safe on every
 * replica: claims are conditional and made under the account's lock.
 */
@Injectable()
export class HighlightTiktokPublisherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HighlightTiktokPublisherService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly posts: HighlightTiktokPostRepository,
    private readonly gate: HighlightTiktokGateService,
    private readonly schedules: HighlightTiktokScheduleService,
    private readonly sender: HighlightTiktokSenderService,
    private readonly statuses: HighlightTiktokStatusService,
    private readonly release: HighlightTiktokReleaseService,
    private readonly sealer: HighlightSecretSealerService,
    @Inject(HIGHLIGHT_TIKTOK_TIMINGS) private readonly timings: HighlightTiktokTimings,
  ) {}

  onModuleInit(): void {
    if (!currentRoleRunsHighlightPublishing()) return;
    this.timer = setInterval(() => void this.run(), this.timings.tickMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) clearInterval(this.timer);
  }

  /** One pass. Answers how many posts TikTok was asked to make. */
  async tick(now: Date = new Date()): Promise<number> {
    // The time moves while TikTok is waited for: each claim and each init reads it again.
    const clock = highlightTiktokClock(now);
    const waiting = await this.tidy(now);
    // Without the key no token opens: only clean up.
    const sent = this.sealer.isReady() ? await this.publish(waiting, clock) : 0;
    await this.release.releaseDue(clock());
    return sent;
  }

  /**
   * What needs no TikTok, so no file outlives its hold: dead leases, gone clips and files, and the
   * times of every account with a waiting post. Answers those accounts.
   */
  private async tidy(now: Date): Promise<string[]> {
    await this.posts.pruneSends(new Date(now.getTime() - HIGHLIGHT_SCHEDULE_MS_PER_DAY));
    await this.recover(now);
    await this.cancelWithoutClip();
    await this.failWithoutFile(now);
    const waiting = await this.posts.openIdsWithQueued();
    for (const openId of waiting) await this.schedules.replan(openId, now);
    return waiting;
  }

  private async publish(waiting: readonly string[], clock: HighlightTiktokClock): Promise<number> {
    await this.statuses.checkDue(clock);
    const gate = await this.gate.openGate();
    if (gate === null) return 0;
    let sent = 0;
    for (const openId of waiting) sent += await this.sender.sendDue(openId, gate, clock);
    return sent;
  }

  /** A holder that died: if TikTok was being asked, nobody knows the outcome; else it waits again. */
  private async recover(now: Date): Promise<void> {
    for (const post of await this.posts.staleLeases(now)) {
      const asked = post.initStartedAt !== null;
      await this.posts.patchUnchanged(post, {
        leaseOwner: null,
        leaseExpiresAt: null,
        ...(asked
          ? {
              status: HighlightTiktokPostStatus.OUTCOME_UNKNOWN,
              errorCode: HighlightErrorCode.HIGHLIGHT_TIKTOK_OUTCOME_UNKNOWN,
            }
          : { status: HighlightTiktokPostStatus.QUEUED }),
      });
    }
  }

  private async cancelWithoutClip(): Promise<void> {
    for (const post of await this.posts.queuedWithoutClip()) {
      await this.posts.patchUnchanged(post, {
        status: HighlightTiktokPostStatus.CANCELLED,
        activeKey: null,
      });
    }
  }

  private async failWithoutFile(now: Date): Promise<void> {
    const before = new Date(now.getTime() - HIGHLIGHT_TIKTOK_POST_LEASE_MS);
    for (const post of await this.posts.queuedWithoutFile(before)) {
      await this.posts.patchUnchanged(post, {
        status: HighlightTiktokPostStatus.FAILED,
        errorCode: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
        activeKey: null,
      });
    }
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.tick();
    } catch {
      this.logger.warn('tiktok tick failed');
    } finally {
      this.running = false;
    }
  }
}
