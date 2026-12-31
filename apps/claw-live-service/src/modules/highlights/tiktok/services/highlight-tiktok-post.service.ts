import { Injectable } from '@nestjs/common';
import {
  HighlightErrorCode,
  type HighlightTiktokPostListResponse,
  type HighlightTiktokPostView,
} from '@claw/shared-types';

import { sha256Hex } from '../../../../common/utilities/hash.utility';
import { HighlightTiktokPostStatus } from '../../../../generated/prisma';
import { type PrismaSession } from '../../../../generated/prisma/client';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import {
  HIGHLIGHT_PUBLISH_KEY_PATTERN,
  HIGHLIGHT_SCHEDULE_MS_PER_DAY,
} from '../../youtube/constants/highlight-youtube-upload.constants';
import { HighlightTiktokHoldAdapter } from '../adapters/highlight-tiktok-hold.adapter';
import { HighlightTiktokPostRepository } from '../repositories/highlight-tiktok-post.repository';
import type {
  HighlightTiktokCreateCommand,
  HighlightTiktokNewPost,
  HighlightTiktokQueueRequest,
  HighlightTiktokTarget,
} from '../types/highlight-tiktok.types';
import {
  highlightTiktokLimits,
  highlightTiktokPlanRules,
} from '../utilities/highlight-tiktok-limits.utility';
import { planHighlightTiktokTimes } from '../utilities/highlight-tiktok-plan.utility';
import {
  highlightTiktokActiveKey,
  newHighlightTiktokPosts,
  requestedHighlightTiktokTimes,
} from '../utilities/highlight-tiktok-queue.utility';
import { toHighlightTiktokPostView } from '../utilities/highlight-tiktok-view.utility';
import { HighlightTiktokAdmissionService } from './highlight-tiktok-admission.service';
import { HighlightTiktokCreatorService } from './highlight-tiktok-creator.service';
import { HighlightTiktokGateService } from './highlight-tiktok-gate.service';
import { HighlightTiktokReleaseService } from './highlight-tiktok-release.service';
import { HighlightTiktokScheduleService } from './highlight-tiktok-schedule.service';

/**
 * Queueing, listing and cancelling TikTok posts. The 60-minute rule is checked here against what
 * already waits on the same TikTok account, so it cannot be split over several requests.
 */
@Injectable()
export class HighlightTiktokPostService {
  constructor(
    private readonly posts: HighlightTiktokPostRepository,
    private readonly gate: HighlightTiktokGateService,
    private readonly access: HighlightAccessService,
    private readonly admission: HighlightTiktokAdmissionService,
    private readonly creators: HighlightTiktokCreatorService,
    private readonly holds: HighlightTiktokHoldAdapter,
    private readonly schedules: HighlightTiktokScheduleService,
    private readonly release: HighlightTiktokReleaseService,
  ) {}

  async create(command: HighlightTiktokCreateCommand): Promise<HighlightTiktokPostListResponse> {
    const { userId, jobId, body } = command;
    const key = this.requireKey(command.idempotencyKey);
    const requestHash = sha256Hex(JSON.stringify({ jobId, body }));
    const replayed = await this.replay(userId, key, requestHash);
    if (replayed !== null) return replayed;
    const gate = await this.gate.requirePublishing();
    await this.access.requireNewWork(userId);
    const account = await this.creators.requireAccount(userId, body.accountId);
    this.admission.requireDeclarations(body);
    const targets = await this.admission.targets(userId, jobId, body);
    const creator = await this.creators.creator(account);
    this.admission.requireAllowed(body, creator, gate.credentials.audited);
    if (targets.some((t) => Math.ceil(t.durationMs / 1000) > creator.maxVideoDurationSeconds)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_CLIP_TOO_LONG);
    }
    const rows = await this.queue({ command, gate, account, targets, key, requestHash });
    await this.holdFiles(rows, targets);
    return this.byKey(userId, key);
  }

  async list(userId: string, jobId: string | undefined): Promise<HighlightTiktokPostListResponse> {
    const rows = await this.posts.listOwned(userId, jobId);
    return { items: rows.map(toHighlightTiktokPostView) };
  }

  /** Allowed until TikTok has been asked. Always open to the owner. */
  async cancel(userId: string, postId: string): Promise<HighlightTiktokPostView> {
    const post = await this.posts.findOwned(userId, postId);
    if (post === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    if (post.status === HighlightTiktokPostStatus.CANCELLED) return toHighlightTiktokPostView(post);
    const waiting =
      post.status === HighlightTiktokPostStatus.QUEUED ||
      (post.status === HighlightTiktokPostStatus.POSTING && post.initStartedAt === null);
    const cancelled =
      waiting &&
      (await this.posts.patchUnchanged(post, {
        status: HighlightTiktokPostStatus.CANCELLED,
        activeKey: null,
      }));
    if (!cancelled) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    const now = new Date();
    await this.schedules.replan(post.openId, now);
    await this.release.releaseDue(now);
    const after = await this.posts.findOwned(userId, postId);
    return toHighlightTiktokPostView(after ?? post);
  }

  private requireKey(header: string | undefined): string {
    if (header === undefined || !HIGHLIGHT_PUBLISH_KEY_PATTERN.test(header)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_IDEMPOTENCY_KEY_REQUIRED);
    }
    return header;
  }

  private async replay(
    userId: string,
    key: string,
    requestHash: string,
  ): Promise<HighlightTiktokPostListResponse | null> {
    const rows = await this.posts.findByKey(userId, key);
    if (rows.length === 0) return null;
    if (rows.some((row) => row.requestHash !== requestHash)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_IDEMPOTENCY_CONFLICT);
    }
    return { items: rows.map(toHighlightTiktokPostView) };
  }

  private async byKey(userId: string, key: string): Promise<HighlightTiktokPostListResponse> {
    const rows = await this.posts.findByKey(userId, key);
    return { items: rows.map(toHighlightTiktokPostView) };
  }

  private async requireRoom(request: HighlightTiktokQueueRequest): Promise<void> {
    const { gate, targets } = request;
    const { userId } = request.command;
    const limits = highlightTiktokLimits(gate.policy);
    const pending = await this.posts.countPending(userId);
    const bytes = targets.reduce((total, t) => total + t.bytes, await this.posts.heldBytes(userId));
    if (pending + targets.length > limits.maxPendingPosts || bytes > limits.maxHeldBytes) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_PENDING_LIMIT);
    }
  }

  /** Checks the times and writes the rows in one step, under the TikTok account's lock. */
  private queue(request: HighlightTiktokQueueRequest): Promise<HighlightTiktokNewPost[]> {
    const { openId } = request.account;
    return this.posts.withAccountLock(openId, async (db) => {
      const keys = request.targets.map((target) => highlightTiktokActiveKey(target, openId));
      if ((await this.posts.takenKeys(keys)) > 0) throw this.duplicate();
      await this.requireRoom(request);
      const rows = await this.planned(db, request);
      if (!(await this.posts.insert(db, rows))) throw this.duplicate();
      return rows;
    });
  }

  private duplicate(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_DUPLICATE_POST);
  }

  /**
   * The new rows with their times, and the waiting posts moved as far as the daily limit requires.
   * Every refusal happens before the first write.
   */
  private async planned(
    db: PrismaSession,
    request: HighlightTiktokQueueRequest,
  ): Promise<HighlightTiktokNewPost[]> {
    const { openId } = request.account;
    const limits = highlightTiktokLimits(request.gate.policy);
    const now = new Date();
    const waiting = await this.posts.queued(db, openId);
    const last = waiting.at(-1)?.publishAt.getTime() ?? 0;
    const times = requestedHighlightTiktokTimes(request, limits, last, now);
    const rows = newHighlightTiktokPosts(request, times, limits, now);
    const since = new Date(now.getTime() - HIGHLIGHT_SCHEDULE_MS_PER_DAY);
    const plan = planHighlightTiktokTimes(
      [...waiting, ...rows],
      await this.posts.sentSince(db, openId, since),
      highlightTiktokPlanRules(limits),
      now,
    );
    const late = [...waiting, ...rows].some(
      (post) => (plan.get(post.id)?.getTime() ?? 0) > new Date(post.holdUntil).getTime(),
    );
    if (late) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SCHEDULE_TOO_FAR);
    for (const post of waiting) {
      const time = plan.get(post.id);
      if (time !== undefined && time.getTime() !== post.publishAt.getTime()) {
        await this.posts.move(db, post, time);
      }
    }
    return rows.map((row) => ({ ...row, publishAt: plan.get(row.id) ?? row.publishAt }));
  }

  /** Rows first, then the files: a file is never on the volume without a row that owns it. */
  private async holdFiles(
    rows: readonly HighlightTiktokNewPost[],
    targets: readonly HighlightTiktokTarget[],
  ): Promise<void> {
    const ids = rows.map((row) => row.id);
    for (const row of rows) {
      const path = targets.find((t) => t.renditionId === row.renditionId)?.relativePath ?? '';
      if (!(await this.holds.hold(row.id, path))) {
        await this.posts.remove(ids);
        for (const id of ids) await this.holds.release(id);
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
      }
    }
    await this.posts.markHeld(ids, new Date());
  }
}
