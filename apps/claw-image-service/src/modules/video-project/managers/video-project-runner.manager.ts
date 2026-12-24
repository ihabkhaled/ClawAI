import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';

import { VideoProjectStep } from '../../../generated/prisma';
import {
  MS_PER_SECOND,
  RENEWALS_PER_LEASE,
  VIDEO_CLOCK,
  VIDEO_END_CODES,
  VIDEO_PROJECT_STORE,
  VIDEO_SETTINGS,
} from '../constants/video-project-runtime.constants';
import type { RunCheck, RunContext, StepOutcome } from '../types/video-project-run.types';
import type {
  VideoProjectSettings,
  VideoSettingsReader,
} from '../types/video-project-settings.types';
import type { VideoProjectStore, VideoProjectWithShots } from '../types/video-project-store.types';
import { LeaseLostError } from '../utilities/video-project-lease-lost.error';
import { addMinutes } from '../utilities/video-project-day.utility';
import { reachedPlanLimit } from '../utilities/video-project-plan-limit.utility';
import { nextStep } from '../utilities/video-project-transitions.utility';
import { VideoProjectAssembleManager } from './video-project-assemble.manager';
import { VideoProjectAudioManager } from './video-project-audio.manager';
import { VideoProjectFinisherManager } from './video-project-finisher.manager';
import { VideoProjectPicturesManager } from './video-project-pictures.manager';
import { VideoProjectShotsManager } from './video-project-shots.manager';

/** The context of one run: reads the row, tells stop from lost lease, and aborts the long calls when the lease is gone. */
class ProjectRunContext implements RunContext {
  private lost = false;
  private readonly controller = new AbortController();

  constructor(
    private readonly store: VideoProjectStore,
    readonly projectId: string,
    readonly userId: string,
    readonly owner: string,
    readonly settings: VideoProjectSettings,
  ) {}

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  markLost(): void {
    this.lost = true;
    this.controller.abort();
  }

  leaseLost(): boolean {
    return this.lost;
  }

  assertHeld(): void {
    if (this.lost) throw new LeaseLostError();
  }

  async project(): Promise<VideoProjectWithShots> {
    this.assertHeld();
    const project = await this.store.findById(this.projectId);
    if (project === null) throw new LeaseLostError();
    return project;
  }

  async check(): Promise<RunCheck> {
    const project = await this.project();
    return project.stopRequestedAt === null ? 'GO' : 'STOP';
  }

  async shouldEnd(): Promise<boolean> {
    if (this.lost) return true;
    const project = await this.store.findById(this.projectId);
    return project?.stopRequestedAt !== null;
  }
}

/**
 * Runs one project from QUEUED to a finished video: storyboard, shots, voice, music, join, check, delivery. One
 * worker at a time holds the lease and renews it; a crash leaves the saved step and the saved shots, and the next
 * worker goes on from them. A project that keeps crashing is ended and refunded after `maxResumes`.
 */
@Injectable()
export class VideoProjectRunnerManager {
  private readonly logger = new Logger(VideoProjectRunnerManager.name);
  private readonly owner = `image:${randomUUID()}`;

  constructor(
    @Inject(VIDEO_PROJECT_STORE) private readonly store: VideoProjectStore,
    @Inject(VIDEO_SETTINGS) private readonly settingsReader: VideoSettingsReader,
    @Inject(VIDEO_CLOCK) private readonly clock: () => Date,
    private readonly shots: VideoProjectShotsManager,
    private readonly audio: VideoProjectAudioManager,
    private readonly assemble: VideoProjectAssembleManager,
    private readonly finisher: VideoProjectFinisherManager,
    private readonly pictures: VideoProjectPicturesManager,
  ) {}

  /** Takes the lease and runs the project until it ends, is stopped, or this worker loses the lease. Never throws. */
  async run(projectId: string): Promise<void> {
    const settings = this.settingsReader.read();
    const claimed = await this.store.claimLease(
      projectId,
      this.owner,
      this.clock(),
      settings.leaseSeconds,
    );
    if (!claimed) return;
    const project = await this.store.findById(projectId);
    if (project === null) return;
    const ctx = new ProjectRunContext(this.store, projectId, project.userId, this.owner, settings);
    const heartbeat = setInterval(
      () => void this.renew(ctx),
      Math.max(1, Math.floor(settings.leaseSeconds / RENEWALS_PER_LEASE)) * MS_PER_SECOND,
    );
    try {
      await this.drive(ctx, project);
    } catch (error: unknown) {
      if (error instanceof LeaseLostError) {
        this.logger.warn(`project ${projectId}: lease lost, another worker goes on`);
        return;
      }
      this.logger.error(`project ${projectId}: run failed and will be resumed`, error);
      await this.store.releaseLease(projectId, this.owner);
    } finally {
      clearInterval(heartbeat);
    }
  }

  private async renew(ctx: ProjectRunContext): Promise<void> {
    try {
      const kept = await this.store.renewLease(
        ctx.projectId,
        ctx.owner,
        this.clock(),
        ctx.settings.leaseSeconds,
      );
      if (!kept) ctx.markLost();
    } catch {
      // The next beat tries again; the lease only counts as lost when the store answers no.
      this.logger.warn(`project ${ctx.projectId}: lease renewal did not reach the database`);
    }
  }

  private async drive(ctx: ProjectRunContext, first: VideoProjectWithShots): Promise<void> {
    if (await this.endedByPlanLimit(ctx, first.step)) return;
    if (first.resumeCount > ctx.settings.maxResumes && first.step !== VideoProjectStep.DELIVER) {
      await this.finisher.noVideo(ctx, VIDEO_END_CODES.CRASHED);
      return;
    }
    const deadline = addMinutes(first.startedAt ?? this.clock(), ctx.settings.jobTimeoutMinutes);
    let step = first.step;
    for (;;) {
      // A finished file is delivered whatever happens now: stop and the clock only matter before it.
      const delivering = step === VideoProjectStep.DELIVER;
      // A refusal in the step just done: nothing after it may take another hold.
      if (await this.endedByPlanLimit(ctx, step)) return;
      if (!delivering && (await ctx.check()) === 'STOP') {
        await this.finisher.stop(ctx);
        return;
      }
      if (!delivering && this.clock() > deadline) {
        await this.finisher.noVideo(ctx, VIDEO_END_CODES.TIMED_OUT);
        return;
      }
      const result = await this.doStep(ctx, step);
      if (result === 'ENDED') return;
      const following = nextStep(step);
      if (following === null) return;
      if (
        !(await this.store.advanceStep(ctx.projectId, ctx.owner, this.clock(), step, following))
      ) {
        throw new LeaseLostError();
      }
      step = following;
    }
  }

  /** A finished file is still delivered; before it, the monthly plan limit ends the project and gives back what it paid. */
  private async endedByPlanLimit(ctx: ProjectRunContext, step: VideoProjectStep): Promise<boolean> {
    if (step === VideoProjectStep.DELIVER || !reachedPlanLimit((await ctx.project()).shots)) {
      return false;
    }
    await this.finisher.noVideo(ctx, VIDEO_END_CODES.PLAN_LIMIT);
    return true;
  }

  /** ENDED: the project is finished (stopped, failed or delivered). NEXT: the step is done. */
  private async doStep(ctx: ProjectRunContext, step: VideoProjectStep): Promise<StepOutcome> {
    switch (step) {
      case VideoProjectStep.STORYBOARD:
        // The checked storyboard was written when the project was made.
        return 'NEXT';
      case VideoProjectStep.SHOTS:
        return (await this.pictures.run(ctx)) === 'STOP' || (await this.shots.run(ctx)) === 'STOP'
          ? this.ended(this.finisher.stop(ctx))
          : 'NEXT';
      case VideoProjectStep.VOICE:
        await this.audio.makeVoice(ctx);
        return 'NEXT';
      case VideoProjectStep.MUSIC:
        await this.audio.makeMusic(ctx);
        return 'NEXT';
      case VideoProjectStep.ASSEMBLE:
        return this.joined(ctx);
      case VideoProjectStep.CHECK:
        return this.checked(ctx);
      case VideoProjectStep.DELIVER:
        return this.delivered(ctx);
    }
  }

  private async ended(done: Promise<void>): Promise<'ENDED'> {
    await done;
    return 'ENDED';
  }

  private async joined(ctx: ProjectRunContext): Promise<StepOutcome> {
    const result = await this.assemble.run(ctx);
    if (result.kind === 'STOP') return this.ended(this.finisher.stop(ctx));
    if (result.kind === 'FAILED') return this.ended(this.finisher.noVideo(ctx, result.code));
    return 'NEXT';
  }

  /** The proof of the file: the joined file is on the project and is the size of a video. */
  private async checked(ctx: ProjectRunContext): Promise<StepOutcome> {
    const project = await ctx.project();
    return project.outputFileId === null
      ? this.ended(this.finisher.noVideo(ctx, VIDEO_END_CODES.ASSEMBLE_FAILED))
      : 'NEXT';
  }

  private async delivered(ctx: ProjectRunContext): Promise<'ENDED'> {
    const project = await ctx.project();
    return project.outputFileId === null
      ? this.ended(this.finisher.noVideo(ctx, VIDEO_END_CODES.ASSEMBLE_FAILED))
      : this.ended(this.finisher.complete(ctx, project.outputFileId));
  }
}
