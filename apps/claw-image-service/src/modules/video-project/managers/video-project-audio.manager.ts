import { Inject, Injectable, Optional } from '@nestjs/common';

import { type VideoShot, VideoShotKind, VideoShotStatus } from '../../../generated/prisma';
import {
  AUDIO_STEP_LIMIT,
  VIDEO_CLOCK,
  VIDEO_END_CODES,
  VIDEO_MUSIC_PORT,
  VIDEO_PROJECT_STORE,
  VIDEO_VOICE_PORT,
  VOICE_FIT_TOLERANCE_MS,
} from '../constants/video-project-runtime.constants';
import type { StoredVideoPlan } from '../types/video-project-plan.types';
import type { AudioKind, RunContext } from '../types/video-project-run.types';
import type { VideoProjectStore, VideoProjectWithShots } from '../types/video-project-store.types';
import type { AudioOutcome, MusicMakerPort, VoiceMakerPort } from '../types/video-ports.types';
import { lookupOptional } from '../utilities/video-project-lookup.utility';
import { pictureLengthMs } from '../utilities/video-project-compose-spec.utility';
import { keepUntil } from '../utilities/video-project-money.utility';

/**
 * The voice and the music. Both are extras: when one cannot be made the video goes on without it and its price
 * is not kept (the row never reaches SETTLED, so the end of the project gives those units back).
 */
@Injectable()
export class VideoProjectAudioManager {
  constructor(
    @Inject(VIDEO_PROJECT_STORE) private readonly store: VideoProjectStore,
    @Inject(VIDEO_CLOCK) private readonly clock: () => Date,
    @Optional() @Inject(VIDEO_VOICE_PORT) private readonly voice?: VoiceMakerPort,
    @Optional() @Inject(VIDEO_MUSIC_PORT) private readonly music?: MusicMakerPort,
  ) {}

  async makeVoice(ctx: RunContext): Promise<void> {
    await this.make(ctx, VideoShotKind.VOICE);
  }

  async makeMusic(ctx: RunContext): Promise<void> {
    await this.make(ctx, VideoShotKind.MUSIC);
  }

  private async make(ctx: RunContext, kind: AudioKind): Promise<void> {
    for (let step = 0; step < AUDIO_STEP_LIMIT; step += 1) {
      if ((await ctx.check()) === 'STOP') return;
      const project = await ctx.project();
      const row = project.shots.find((shot) => shot.kind === kind);
      if (row === undefined) return;
      if (await this.move(ctx, project, row, kind)) return;
    }
  }

  /** One move of the audio row. True when the row has nothing left to do. */
  private async move(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
    kind: AudioKind,
  ): Promise<boolean> {
    switch (row.status) {
      case VideoShotStatus.SETTLED:
      case VideoShotStatus.SKIPPED:
        return true;
      case VideoShotStatus.STORED:
        // A restart between storing and checking a voice: it is measured again before anything is booked.
        if (await this.dropVoiceThatDoesNotFit(project, row)) return false;
        // The hold of a kept voice or music is finalized first, then the row closes (never the other way round).
        await this.settleHold(project, row, kind);
        await this.store.settleShot(row.id, project.id, 0, row.vendorCostMicroUsd);
        return false;
      case VideoShotStatus.PENDING:
        await this.store.claimShot(row.id);
        return false;
      case VideoShotStatus.HELD:
        if (!(await this.store.markRunning(row.id, this.clock()))) return false;
        await this.call(ctx, project, row, kind);
        return false;
      case VideoShotStatus.RUNNING:
        // A restart in the middle of a call we cannot see the end of: nothing was kept, so the hold goes back and
        // the call is not paid for twice. The video goes on without it.
        await this.giveHoldBack(row, kind);
        await this.store.markFailed(row.id, VIDEO_END_CODES.VENDOR_STATE_UNKNOWN);
        await this.bookLost(project, row);
        return false;
      case VideoShotStatus.FAILED:
        await this.store.skip(row.id, row.errorCode ?? VIDEO_END_CODES.UNAVAILABLE);
        return false;
    }
  }

  private makerOf(kind: AudioKind): VoiceMakerPort | MusicMakerPort | undefined {
    return kind === VideoShotKind.VOICE ? this.voice : this.music;
  }

  private async settleHold(
    project: VideoProjectWithShots,
    row: VideoShot,
    kind: AudioKind,
  ): Promise<void> {
    const plan = project.spec as unknown as StoredVideoPlan;
    const units = kind === VideoShotKind.VOICE ? (plan.voiceText?.length ?? 0) : 1;
    await this.makerOf(kind)?.settle({
      requestId: row.id,
      reservationId: row.holdReservationId,
      units,
    });
  }

  private async giveHoldBack(row: VideoShot, kind: AudioKind): Promise<void> {
    await this.makerOf(kind)?.release(row.id, row.holdReservationId);
  }

  private lineOf(project: VideoProjectWithShots, kind: AudioKind): number {
    const plan = project.spec as unknown as StoredVideoPlan;
    const ref = kind === VideoShotKind.VOICE ? plan.units.voice?.ref : plan.units.music?.ref;
    return ref === undefined ? 0 : (lookupOptional(plan.vendorLines, ref) ?? 0);
  }

  private async bookLost(project: VideoProjectWithShots, row: VideoShot): Promise<void> {
    const kind = row.kind === VideoShotKind.VOICE ? VideoShotKind.VOICE : VideoShotKind.MUSIC;
    const cost = this.lineOf(project, kind);
    if (cost <= 0) return;
    await this.store.addVendorCost(project.id, cost);
    await this.store.addPlatformCost(project.id, cost);
  }

  private async call(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
    kind: AudioKind,
  ): Promise<void> {
    const outcome = await this.ask(ctx, project, row, kind);
    ctx.assertHeld();
    if (outcome.kind === 'UNAVAILABLE') {
      await this.store.markFailed(
        row.id,
        outcome.reason === VIDEO_END_CODES.PLAN_LIMIT
          ? VIDEO_END_CODES.PLAN_LIMIT
          : VIDEO_END_CODES.UNAVAILABLE,
      );
      return;
    }
    const cost = outcome.audio.vendorMicroUsd ?? this.lineOf(project, kind);
    const stored = await this.store.markStored(row.id, {
      outputFileId: outcome.audio.fileId,
      outputBytes: outcome.audio.bytes,
      outputMs: outcome.audio.ms,
      keepUntil: keepUntil(this.clock(), ctx.settings.shotKeepDays),
      vendorCostMicroUsd: cost,
    });
    if (!stored) return;
    await this.store.addVendorCost(project.id, cost);
    // Checked at once, so a Stop right after never books a voice the video cannot use.
    const fresh = (await ctx.project()).shots.find((shot) => shot.id === row.id);
    if (fresh !== undefined) await this.dropVoiceThatDoesNotFit(project, fresh);
  }

  /**
   * Speech is never cut, and the join refuses a voice longer than the picture: that would lose the whole video.
   * Such a voice is left out: its hold goes back (the user does not pay) and the platform bears its vendor bill.
   */
  private async dropVoiceThatDoesNotFit(
    project: VideoProjectWithShots,
    row: VideoShot,
  ): Promise<boolean> {
    if (row.kind !== VideoShotKind.VOICE) return false;
    const pictureMs = pictureLengthMs(project);
    if (pictureMs === null || (row.outputMs ?? 0) <= pictureMs + VOICE_FIT_TOLERANCE_MS) {
      return false;
    }
    await this.voice?.release(row.id, row.holdReservationId);
    await this.store.markFailed(row.id, VIDEO_END_CODES.VOICE_TOO_LONG);
    await this.store.addPlatformCost(project.id, row.vendorCostMicroUsd);
    return true;
  }

  private async ask(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
    kind: AudioKind,
  ): Promise<AudioOutcome> {
    const plan = project.spec as unknown as StoredVideoPlan;
    const common = {
      userId: project.userId,
      projectId: project.id,
      requestId: row.id,
      onHold: async (reservationId: string) => {
        await this.store.setHold(row.id, reservationId);
      },
      isCancelled: () => ctx.shouldEnd(),
    };
    try {
      if (kind === VideoShotKind.VOICE) {
        if (this.voice === undefined || plan.voiceText === null) {
          return { kind: 'UNAVAILABLE', reason: 'NO_VOICE_MAKER' };
        }
        return await this.voice.speak({
          ...common,
          text: plan.voiceText,
          language: project.language ?? 'en',
        });
      }
      if (this.music === undefined || plan.musicPrompt === null) {
        return { kind: 'UNAVAILABLE', reason: 'NO_MUSIC_MAKER' };
      }
      return await this.music.compose({
        ...common,
        prompt: plan.musicPrompt,
        seconds: Math.min(project.targetSeconds, ctx.settings.musicMaxSeconds),
      });
    } catch {
      return { kind: 'UNAVAILABLE', reason: 'ERROR' };
    }
  }
}
