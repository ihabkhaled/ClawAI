import type { MotionSpec } from '@claw/shared-convert';
import { Inject, Injectable } from '@nestjs/common';

import { type VideoShot, VideoShotKind, VideoShotStatus } from '../../../generated/prisma';
import {
  ASSEMBLE_MAX_CAPTIONS,
  MS_PER_SECOND,
  VIDEO_COMPOSE_PORT,
  VIDEO_END_CODES,
  VIDEO_MIN_OUTPUT_BYTES,
  VIDEO_PROJECT_STORE,
} from '../constants/video-project-runtime.constants';
import type { FilmedBoard, StoredVideoPlan, VideoShape } from '../types/video-project-plan.types';
import type { AssembleEnd, RunContext } from '../types/video-project-run.types';
import type { VideoProjectStore, VideoProjectWithShots } from '../types/video-project-store.types';
import type { ComposePort, ComposeRequest } from '../types/video-ports.types';
import { buildCaptions } from '../utilities/video-project-captions.utility';
import {
  buildAssembleSpec,
  buildMotionSpec,
} from '../utilities/video-project-compose-spec.utility';
import { narrationLines } from '../utilities/video-project-plan.utility';

/**
 * The join: filmed clips become one video (assemble), a drawn storyboard becomes one video (motion). A failed join
 * is tried again from the stored shots, never from new vendor calls, up to `assembleAttempts`.
 */
@Injectable()
export class VideoProjectAssembleManager {
  constructor(
    @Inject(VIDEO_PROJECT_STORE) private readonly store: VideoProjectStore,
    @Inject(VIDEO_COMPOSE_PORT) private readonly compose: ComposePort,
  ) {}

  async run(ctx: RunContext): Promise<AssembleEnd> {
    for (;;) {
      if ((await ctx.check()) === 'STOP') return { kind: 'STOP' };
      const project = await ctx.project();
      if (project.outputFileId !== null) return { kind: 'OK', fileId: project.outputFileId };
      if (project.assembleAttempts >= ctx.settings.assembleAttempts) {
        return { kind: 'FAILED', code: VIDEO_END_CODES.ASSEMBLE_FAILED };
      }
      const request = this.requestFor(ctx, project);
      // A scene with no clip at all (no vendor at the quoted price, and the drawn version failed too): the video ends
      // honestly, the user pays nothing for it, and the card says a scene could not be made.
      if (request === null) return { kind: 'FAILED', code: VIDEO_END_CODES.SCENE_UNAVAILABLE };
      await this.store.incrementAssembleAttempts(project.id);
      const requestId = `${project.id}:join:${String(project.assembleAttempts + 1)}`;
      const ended = await this.joinOnce(ctx, project, requestId, request);
      if (ended !== null) return ended;
    }
  }

  /** One join. Null means it failed and may be tried again. */
  private async joinOnce(
    ctx: RunContext,
    project: VideoProjectWithShots,
    requestId: string,
    request: ComposeRequest,
  ): Promise<AssembleEnd | null> {
    const watcher = setInterval(
      () => {
        void ctx
          .check()
          .then(async (state) => {
            if (state === 'STOP') await this.compose.stop(project.userId, requestId);
          })
          .catch(() => this.compose.stop(project.userId, requestId));
      },
      Math.max(1, ctx.settings.pollSeconds) * MS_PER_SECOND,
    );
    try {
      const made = await this.compose.run({
        userId: project.userId,
        requestId,
        ...(project.language === null ? {} : { locale: project.language }),
        request,
        signal: ctx.signal,
      });
      ctx.assertHeld();
      if (!made.ok) {
        return made.stopped && (await ctx.check()) === 'STOP' ? { kind: 'STOP' } : null;
      }
      if (made.bytes < VIDEO_MIN_OUTPUT_BYTES) return null;
      await this.store.setOutput(project.id, ctx.owner, made.fileId, this.lengthMs(project));
      return { kind: 'OK', fileId: made.fileId };
    } finally {
      clearInterval(watcher);
    }
  }

  private lengthMs(project: VideoProjectWithShots): number | null {
    return project.targetSeconds > 0 ? project.targetSeconds * MS_PER_SECOND : null;
  }

  private bytesOf(shots: readonly VideoShot[], kind: VideoShotKind): VideoShot | undefined {
    return shots.find(
      (shot) =>
        shot.kind === kind && shot.status === VideoShotStatus.SETTLED && shot.outputFileId !== null,
    );
  }

  private picturesOf(shots: readonly VideoShot[]): Map<string, string> {
    return new Map(
      shots.flatMap((shot) =>
        shot.kind === VideoShotKind.PICTURE &&
        shot.status === VideoShotStatus.SETTLED &&
        shot.outputFileId !== null
          ? [[shot.sceneId, shot.outputFileId] as const]
          : [],
      ),
    );
  }

  /** The compose request of this project from what is stored now, or null when a clip is missing. */
  private requestFor(ctx: RunContext, project: VideoProjectWithShots): ComposeRequest | null {
    const plan = project.spec as unknown as StoredVideoPlan;
    const voice = this.bytesOf(project.shots, VideoShotKind.VOICE);
    const music = this.bytesOf(project.shots, VideoShotKind.MUSIC);
    if (plan.look === 'DRAWN') {
      const spec: MotionSpec = buildMotionSpec({
        board: plan.storyboard as MotionSpec,
        wantedHeight: project.height,
        voiceFileId: voice?.outputFileId ?? null,
        musicFileId: music?.outputFileId ?? null,
        captions: project.captions,
        endCard: project.endCard,
        endCardSeconds: ctx.settings.endCardSeconds,
        pictures: this.picturesOf(project.shots),
      });
      return { kind: 'motion', spec };
    }
    const board = plan.storyboard as FilmedBoard;
    const voiceMs = voice?.outputMs ?? 0;
    const cues =
      project.captions && voice !== undefined
        ? buildCaptions(
            narrationLines(board),
            voiceMs,
            ctx.settings.captionChars,
            ASSEMBLE_MAX_CAPTIONS,
          )
        : [];
    const spec = buildAssembleSpec({
      board,
      shots: project.shots,
      shape: project.shape as VideoShape,
      wantedHeight: project.height,
      voiceFileId: voice?.outputFileId ?? null,
      musicFileId: music?.outputFileId ?? null,
      captions: cues,
      fadeMs: ctx.settings.fadeMs,
    });
    return spec === null ? null : { kind: 'assemble', spec };
  }
}
