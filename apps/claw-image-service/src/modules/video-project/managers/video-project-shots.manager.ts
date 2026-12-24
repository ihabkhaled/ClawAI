import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { type VideoShot, VideoShotKind, VideoShotStatus } from '../../../generated/prisma';
import {
  FALLBACK_BODY_CHARS,
  FALLBACK_HEADING_CHARS,
  type FilmRung,
  MICRO_PER_CENT,
  SCENE_STEP_LIMIT,
  VIDEO_CLOCK,
  VIDEO_COMPOSE_PORT,
  VIDEO_END_CODES,
  VIDEO_JUDGE_PORT,
  VIDEO_MONEY_PORT,
  VIDEO_PROJECT_STORE,
  VIDEO_SHOT_RUNNER_PORT,
} from '../constants/video-project-runtime.constants';
import type { FilmedBoard, StoredVideoPlan, VideoShape } from '../types/video-project-plan.types';
import type { RunContext, StepEnd } from '../types/video-project-run.types';
import type { VideoProjectStore, VideoProjectWithShots } from '../types/video-project-store.types';
import type {
  ComposePort,
  FilmShotOutcome,
  ShotJudgePort,
  ShotRunnerPort,
  VideoMoneyPort,
} from '../types/video-ports.types';
import { buildFallbackMotionSpec } from '../utilities/video-project-compose-spec.utility';
import { startOfUtcDay } from '../utilities/video-project-day.utility';
import {
  filmedRows,
  isRateLimited,
  ladderFor,
  rungHeight,
  rungOf,
  rungPriceKey,
} from '../utilities/video-project-ladder.utility';
import { lookupOptional } from '../utilities/video-project-lookup.utility';
import { keepUntil } from '../utilities/video-project-money.utility';
import { shotRequestId } from '../utilities/video-project-units.utility';
import { reachedPlanLimit } from '../utilities/video-project-plan-limit.utility';
import { VideoProjectShotBooker } from './video-project-shot-booker.manager';

/**
 * The filmed shots of one project, one scene at a time, up to `parallelShots` at once. Every move is saved before
 * the next one starts, so a restart finds each scene exactly where it was and never buys a clip twice:
 * `vendorCalledAt` is written before the vendor is called, the vendor job id is saved the moment it exists.
 * Money is held per step, never at Start: a filmed clip holds under its own key through the single-clip seam and is
 * settled once its row is stored. This manager books what the platform pays (repeats, lost clips, a clip the judge sent back).
 */
@Injectable()
export class VideoProjectShotsManager {
  private readonly logger = new Logger(VideoProjectShotsManager.name);

  constructor(
    @Inject(VIDEO_PROJECT_STORE) private readonly store: VideoProjectStore,
    @Inject(VIDEO_SHOT_RUNNER_PORT) private readonly runner: ShotRunnerPort,
    @Inject(VIDEO_COMPOSE_PORT) private readonly compose: ComposePort,
    @Inject(VIDEO_MONEY_PORT) private readonly money: VideoMoneyPort,
    @Inject(VIDEO_CLOCK) private readonly clock: () => Date,
    private readonly booker: VideoProjectShotBooker,
    @Optional() @Inject(VIDEO_JUDGE_PORT) private readonly judge?: ShotJudgePort,
  ) {}

  async run(ctx: RunContext): Promise<StepEnd> {
    const project = await ctx.project();
    const plan = project.spec as unknown as StoredVideoPlan;
    if (plan.look !== 'FILMED') return 'DONE';
    const queue = [...new Set(filmedRows(project.shots).map((row) => row.sceneId))];
    let stopped = false;
    const worker = async (): Promise<void> => {
      while (!stopped) {
        const sceneId = queue.shift();
        if (sceneId === undefined) return;
        if ((await this.runScene(ctx, sceneId)) === 'STOP') stopped = true;
      }
    };
    const width = Math.max(1, Math.min(ctx.settings.parallelShots, queue.length));
    await Promise.all(Array.from({ length: width }, worker));
    return stopped ? 'STOP' : 'DONE';
  }

  private async runScene(ctx: RunContext, sceneId: string): Promise<StepEnd> {
    for (let step = 0; step < SCENE_STEP_LIMIT; step += 1) {
      if ((await ctx.check()) === 'STOP') return 'STOP';
      const project = await ctx.project();
      // The monthly plan limit ends the whole project: no other vendor, no drawn replacement.
      if (reachedPlanLimit(project.shots)) return 'DONE';
      const rows = project.shots.filter((shot) => shot.sceneId === sceneId);
      const filmed = rows.find((shot) => shot.kind === VideoShotKind.FILMED);
      const drawn = rows.find((shot) => shot.kind === VideoShotKind.DRAWN);
      if (filmed === undefined) return 'DONE';
      if (drawn !== undefined) {
        if (await this.drawnStep(ctx, project, filmed, drawn)) return 'DONE';
        continue;
      }
      if (await this.filmedStep(ctx, project, filmed)) return 'DONE';
    }
    this.logger.warn(`scene ${sceneId} did not settle inside its step limit`);
    return 'DONE';
  }

  /** One move of a filmed row. True when the scene has nothing left to do. */
  private async filmedStep(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
  ): Promise<boolean> {
    switch (row.status) {
      case VideoShotStatus.SETTLED:
      case VideoShotStatus.SKIPPED:
        return true;
      case VideoShotStatus.STORED:
        await this.book(project, row);
        return false;
      case VideoShotStatus.PENDING:
        await this.claim(ctx, project, row);
        return false;
      case VideoShotStatus.HELD:
        await this.begin(ctx, project, row);
        return false;
      case VideoShotStatus.RUNNING:
        await this.resume(ctx, project, row);
        return false;
      case VideoShotStatus.FAILED:
        await this.afterFailure(ctx, project, row);
        return false;
    }
  }

  /** PENDING to HELD (this worker took it); a vendor at its daily limit is skipped here. */
  private async claim(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
  ): Promise<void> {
    if (!(await this.store.claimShot(row.id))) return;
    const plan = project.spec as unknown as StoredVideoPlan;
    const rung = rungOf(row, plan.best);
    if (rung !== undefined && (await this.vendorAtLimit(ctx, rung.provider, isRateLimited(rung)))) {
      await this.store.markFailed(row.id, VIDEO_END_CODES.VENDOR_LIMIT);
    }
  }

  private async vendorAtLimit(
    ctx: RunContext,
    provider: string,
    limited: boolean,
  ): Promise<boolean> {
    if (!limited || ctx.settings.vendorClipsPerDay <= 0) return false;
    const used = await this.store.countVendorShotsSince(provider, startOfUtcDay(this.clock()));
    return used >= ctx.settings.vendorClipsPerDay;
  }

  private async platformHasRoom(ctx: RunContext): Promise<boolean> {
    const spent = await this.store.platformSpendMicroSince(startOfUtcDay(this.clock()));
    return spent < ctx.settings.platformDailyCents * MICRO_PER_CENT;
  }

  /** HELD: write that the vendor may be called, then call it. */
  private async begin(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
  ): Promise<void> {
    const plan = project.spec as unknown as StoredVideoPlan;
    if (rungOf(row, plan.best) === undefined) {
      await this.store.markFailed(row.id, VIDEO_END_CODES.VENDOR_LIMIT);
      return;
    }
    if (!(await this.store.markRunning(row.id, this.clock()))) return;
    await this.film(ctx, project, row, null);
  }

  /** RUNNING after a restart: poll the vendor job we saved, or admit the state is unknown. */
  private async resume(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
  ): Promise<void> {
    if (row.providerOperationId !== null) {
      await this.film(ctx, project, row, row.providerOperationId);
      return;
    }
    // The vendor may have started a job we never saw the id of. We cannot poll it and must not start a second
    // one blindly: the shot fails, the platform pays for the lost one, and the remake rules go on from there.
    await this.store.markFailed(row.id, VIDEO_END_CODES.VENDOR_STATE_UNKNOWN);
    await this.bookLostVendorCost(project, row);
  }

  private async film(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
    resumeOperationId: string | null,
  ): Promise<void> {
    const plan = project.spec as unknown as StoredVideoPlan;
    const board = plan.storyboard as FilmedBoard;
    const keepSound = board.shots.find((shot) => shot.id === row.sceneId)?.keepSound ?? false;
    const wanted = rungOf(row, plan.best);
    // A clip the vendor already accepted is finished even when the user stops: it is paid and kept.
    let accepted = resumeOperationId !== null;
    const outcome = await this.runner.filmShot({
      userId: project.userId,
      projectId: project.id,
      shotId: row.id,
      requestId: shotRequestId(row),
      provider: row.provider ?? '',
      model: row.model ?? '',
      height:
        row.height ?? (wanted === undefined ? project.height : rungHeight(wanted, project.height)),
      seconds: row.seconds,
      shape: project.shape as VideoShape,
      prompt: row.prompt ?? '',
      referenceFileIds: row.referenceFileIds,
      sound: keepSound,
      resumeOperationId,
      heldSince:
        resumeOperationId === null ? null : (row.vendorCalledAt ?? row.createdAt).getTime(),
      onHold: async (reservationId) => {
        await this.store.setHold(row.id, reservationId);
      },
      onOperation: async (operationId) => {
        accepted = true;
        await this.store.setProviderOperation(row.id, operationId);
      },
      isCancelled: async () => (accepted ? ctx.leaseLost() : ctx.shouldEnd()),
    });
    ctx.assertHeld();
    await this.apply(ctx, project, row, outcome);
  }

  private vendorLine(project: VideoProjectWithShots, ref: string): number {
    return lookupOptional((project.spec as unknown as StoredVideoPlan).vendorLines, ref) ?? 0;
  }

  /** A clip that may have been billed and is gone: the platform's cost, not the user's. */
  private async bookLostVendorCost(project: VideoProjectWithShots, row: VideoShot): Promise<void> {
    const cost = this.vendorLine(project, row.sceneId);
    if (cost <= 0) return;
    await this.store.addVendorCost(project.id, cost);
    await this.store.addPlatformCost(project.id, cost);
  }

  private async apply(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
    outcome: FilmShotOutcome,
  ): Promise<void> {
    switch (outcome.kind) {
      case 'STORED': {
        const line = this.vendorLine(project, row.sceneId);
        const cost = outcome.vendorMicroUsd ?? line;
        const stored = await this.store.markStored(row.id, {
          outputFileId: outcome.fileId,
          outputBytes: outcome.bytes,
          outputMs: outcome.ms,
          keepUntil: keepUntil(this.clock(), ctx.settings.shotKeepDays),
          vendorCostMicroUsd: cost,
          height: outcome.sourceHeight,
        });
        if (!stored) return;
        await this.store.addVendorCost(project.id, cost);
        // A vendor is never chosen when it is dearer than the quote (costsNoMore). If its real bill still came in above
        // the quoted line (its prices moved after the quote), the difference is the platform's, never the user's.
        if (row.rung > 0 && outcome.vendorMicroUsd !== null && cost > line) {
          await this.store.addPlatformCost(project.id, cost - line);
        }
        const fresh = await ctx.project();
        const kept = fresh.shots.find((shot) => shot.id === row.id);
        if (kept === undefined) return;
        if (await this.sentBackByJudge(ctx, fresh, kept, { fileId: outcome.fileId, cost })) return;
        await this.book(fresh, kept);
        return;
      }
      case 'REFUSED':
        await this.store.markFailed(
          row.id,
          outcome.reason === VIDEO_END_CODES.PLAN_LIMIT
            ? VIDEO_END_CODES.PLAN_LIMIT
            : VIDEO_END_CODES.VENDOR_REFUSED,
        );
        return;
      case 'FAILED':
        await this.store.markFailed(row.id, VIDEO_END_CODES.VENDOR_FAILED);
        if (outcome.vendorMayHaveBilled) await this.bookLostVendorCost(project, row);
        return;
      case 'CANCELLED':
        await this.store.markFailed(row.id, VIDEO_END_CODES.CANCELLED_IN_FLIGHT);
        if (outcome.vendorMayHaveBilled) await this.bookLostVendorCost(project, row);
        return;
    }
  }

  /**
   * The quality check (media.check.enabled, seeded off). Only the first try of the first vendor is looked at, so a bad
   * scene is repeated at most once on the platform's bill: the clip is sent back, its hold is released (the user does not
   * pay for it), the platform books its vendor bill, and the shot goes through the normal repeat path. A judge that does
   * not answer never blocks a video: the clip is delivered unchecked.
   */
  private async sentBackByJudge(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
    clip: { fileId: string; cost: number },
  ): Promise<boolean> {
    if (this.judge === undefined || !ctx.settings.checkEnabled) return false;
    if (row.rung !== 0 || row.remakes !== 0) return false;
    const verdict = await this.judge.judge({
      userId: project.userId,
      fileId: clip.fileId,
      brief: row.prompt ?? '',
      seconds: row.seconds,
      passScore: ctx.settings.checkPassScore,
    });
    ctx.assertHeld();
    if (verdict.kind === 'SKIPPED') return false;
    if (verdict.costMicroUsd > 0) {
      await this.store.addVendorCost(project.id, verdict.costMicroUsd);
      await this.store.addPlatformCost(project.id, verdict.costMicroUsd);
    }
    if (verdict.kind === 'PASS') return false;
    await this.runner.release({
      requestId: shotRequestId(row),
      reservationId: row.holdReservationId,
    });
    await this.store.markFailed(row.id, VIDEO_END_CODES.JUDGE_REJECTED);
    await this.store.addPlatformCost(project.id, clip.cost);
    return true;
  }

  /** STORED to SETTLED. The money of the whole video moves once, at the end; here only the row is closed. */
  private async book(project: VideoProjectWithShots, row: VideoShot): Promise<void> {
    await this.booker.book(project.id, row);
  }

  /**
   * A failed shot: repeat it (the platform pays, up to the setting), or move to the next vendor of the ladder, or
   * draw the scene instead. A refusal never repeats on the same vendor. A stopped shot is simply closed.
   */
  private async afterFailure(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
  ): Promise<void> {
    if (row.errorCode === VIDEO_END_CODES.CANCELLED_IN_FLIGHT) {
      await this.store.skip(row.id, VIDEO_END_CODES.CANCELLED_IN_FLIGHT);
      return;
    }
    const plan = project.spec as unknown as StoredVideoPlan;
    const roomToPay = await this.platformHasRoom(ctx);
    const noRepeat =
      row.errorCode === VIDEO_END_CODES.VENDOR_REFUSED ||
      row.errorCode === VIDEO_END_CODES.VENDOR_LIMIT;
    if (!noRepeat && roomToPay && (await this.store.remake(row.id, ctx.settings.remakesPerShot))) {
      return;
    }
    if (roomToPay && (await this.moveToNextVendor(ctx, project, row, plan.best))) return;
    await this.store.createDrawnFallback(project.id, project.userId, {
      sceneId: row.sceneId,
      position: row.position,
      seconds: row.seconds,
      height: row.height,
    });
    await this.store.skip(row.id, VIDEO_END_CODES.DRAWN_INSTEAD);
  }

  private async moveToNextVendor(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
    best: boolean,
  ): Promise<boolean> {
    const ladder = ladderFor(best);
    for (let index = row.rung + 1; index < ladder.length; index += 1) {
      const rung = ladder.at(index);
      if (rung === undefined) continue;
      if (await this.vendorAtLimit(ctx, rung.provider, isRateLimited(rung))) continue;
      if (!(await this.costsNoMore(project, row, rung))) continue;
      const moved = await this.store.nextRung(row.id, {
        rung: index,
        provider: rung.provider,
        model: rung.model,
        priceKey: rungPriceKey(rung, project.height),
        height: rungHeight(rung, project.height),
      });
      if (moved) return true;
    }
    return false;
  }

  /** The user was quoted one price for this shot: a dearer vendor is never used, the scene is drawn instead. */
  private async costsNoMore(
    project: VideoProjectWithShots,
    row: VideoShot,
    rung: FilmRung,
  ): Promise<boolean> {
    const quoted = this.vendorLine(project, row.sceneId);
    const answer = await this.money.quote({
      userId: project.userId,
      units: {
        shots: [
          {
            ref: row.sceneId,
            provider: rung.provider,
            priceKey: rungPriceKey(rung, project.height),
            seconds: row.seconds,
            references: row.referenceFileIds.length,
          },
        ],
        pictures: [],
        voice: null,
        music: null,
      },
    });
    return answer.ok && answer.priceMicroUsd <= quoted;
  }

  /** One move of a drawn replacement scene. True when it is finished (made, or given up). */
  private async drawnStep(
    ctx: RunContext,
    project: VideoProjectWithShots,
    filmed: VideoShot,
    drawn: VideoShot,
  ): Promise<boolean> {
    switch (drawn.status) {
      case VideoShotStatus.SETTLED:
      case VideoShotStatus.FAILED:
      case VideoShotStatus.SKIPPED:
        return true;
      case VideoShotStatus.STORED:
        await this.store.settleShot(drawn.id, project.id, 0, 0);
        return false;
      case VideoShotStatus.PENDING:
        await this.store.claimShot(drawn.id);
        return false;
      case VideoShotStatus.HELD:
        if (!(await this.store.markRunning(drawn.id, this.clock()))) return false;
        await this.drawScene(ctx, project, filmed, drawn);
        return false;
      case VideoShotStatus.RUNNING:
        await this.drawScene(ctx, project, filmed, drawn);
        return false;
    }
  }

  private async drawScene(
    ctx: RunContext,
    project: VideoProjectWithShots,
    filmed: VideoShot,
    drawn: VideoShot,
  ): Promise<void> {
    const plan = project.spec as unknown as StoredVideoPlan;
    const board = plan.storyboard as FilmedBoard;
    const shot = board.shots.find((item) => item.id === filmed.sceneId);
    const spec = buildFallbackMotionSpec({
      shape: project.shape as VideoShape,
      wantedHeight: project.height,
      language: project.language ?? board.language,
      heading: (project.title ?? shot?.say ?? '').slice(0, FALLBACK_HEADING_CHARS) || '...',
      body: (shot?.say ?? shot?.prompt ?? '').slice(0, FALLBACK_BODY_CHARS) || '...',
      seconds: drawn.seconds,
    });
    const made = await this.compose.run({
      userId: project.userId,
      requestId: `${drawn.id}:draw`,
      locale: project.language ?? board.language,
      request: { kind: 'motion', spec },
      signal: ctx.signal,
    });
    ctx.assertHeld();
    if (!made.ok) {
      await this.store.markFailed(drawn.id, VIDEO_END_CODES.ASSEMBLE_FAILED);
      return;
    }
    await this.store.markStored(drawn.id, {
      outputFileId: made.fileId,
      outputBytes: made.bytes,
      outputMs: drawn.seconds * 1000,
      keepUntil: keepUntil(this.clock(), ctx.settings.shotKeepDays),
      vendorCostMicroUsd: 0,
      height: drawn.height,
    });
  }
}
