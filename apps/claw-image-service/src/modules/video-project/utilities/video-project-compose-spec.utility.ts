import {
  type AssembleSpec,
  MotionMove,
  type MotionScene,
  MotionSceneKind,
  type MotionSpec,
} from '@claw/shared-convert';

import { type VideoShot, VideoShotKind } from '../../../generated/prisma';
import { VIDEO_SHOT_KEPT_STATUSES } from '../constants/video-project.constants';
import {
  END_CARD_BODY,
  END_CARD_HEADING,
  END_CARD_SCENE_ID,
  MS_PER_SECOND,
  VIDEO_OUTPUT_FPS,
} from '../constants/video-project-runtime.constants';
import type { CaptionCue } from '../types/video-project-captions.types';
import type { FilmedBoard, StoredVideoPlan, VideoShape } from '../types/video-project-plan.types';
import type { VideoProjectWithShots } from '../types/video-project-store.types';
import { joinHeight } from './video-project-ladder.utility';

/** The row that holds the bytes of one shot: its filmed take, else the drawn scene that replaced it. */
export function clipRowOf(shots: readonly VideoShot[], sceneId: string): VideoShot | undefined {
  const withBytes = (kind: VideoShotKind): VideoShot | undefined =>
    shots.find(
      (shot) =>
        shot.sceneId === sceneId &&
        shot.kind === kind &&
        VIDEO_SHOT_KEPT_STATUSES.includes(shot.status) &&
        shot.outputFileId !== null,
    );
  return withBytes(VideoShotKind.FILMED) ?? withBytes(VideoShotKind.DRAWN);
}

/**
 * How long the picture of a video will be: the clips as the join takes them (filmed), or the scenes (drawn).
 * Null while a filmed clip is missing.
 */
export function pictureLengthMs(
  project: Pick<VideoProjectWithShots, 'spec' | 'shots'>,
): number | null {
  const plan = project.spec as unknown as StoredVideoPlan;
  const board = plan.storyboard;
  if ('scenes' in board) {
    return board.scenes.reduce((sum, scene) => sum + scene.seconds, 0) * MS_PER_SECOND;
  }
  let total = 0;
  for (const shot of board.shots) {
    const row = clipRowOf(project.shots, shot.id);
    if (row === undefined) return null;
    const asked = shot.seconds * MS_PER_SECOND;
    total +=
      row.outputMs === null || row.outputMs === undefined ? asked : Math.min(asked, row.outputMs);
  }
  return total;
}

/** A drawn text scene with its generated picture; without one it stays as written. */
function withPicture(scene: MotionScene, fileId: string | undefined): MotionScene {
  return fileId === undefined
    ? scene
    : { ...scene, kind: MotionSceneKind.PictureText, assetId: fileId };
}

/** The join of a filmed video: every clip in the storyboard's order, the voice, the music, our own captions. */
export function buildAssembleSpec(input: {
  board: FilmedBoard;
  shots: readonly VideoShot[];
  shape: VideoShape;
  wantedHeight: number;
  voiceFileId: string | null;
  musicFileId: string | null;
  captions: readonly CaptionCue[];
  fadeMs: number;
}): AssembleSpec | null {
  const clips: AssembleSpec['clips'] = [];
  for (const shot of input.board.shots) {
    const row = clipRowOf(input.shots, shot.id);
    if (row?.outputFileId === undefined || row.outputFileId === null) return null;
    const made = row.outputMs === null ? shot.seconds : Math.max(1, row.outputMs / 1000);
    clips.push({
      assetId: row.outputFileId,
      seconds: Math.min(shot.seconds, made),
      keepSound: shot.keepSound,
    });
  }
  return {
    shape: input.shape,
    height: joinHeight(input.wantedHeight),
    fps: VIDEO_OUTPUT_FPS,
    clips,
    ...(input.voiceFileId === null ? {} : { voiceAssetId: input.voiceFileId }),
    ...(input.musicFileId === null ? {} : { musicAssetId: input.musicFileId }),
    captions: input.captions.map((cue) => ({
      startMs: cue.startMs,
      endMs: cue.endMs,
      text: cue.text,
    })),
    fadeMs: input.fadeMs,
  };
}

/** The drawn video: the storyboard with the real voice and music files, our size, and the end card on Free. */
export function buildMotionSpec(input: {
  board: MotionSpec;
  wantedHeight: number;
  voiceFileId: string | null;
  musicFileId: string | null;
  captions: boolean;
  endCard: boolean;
  endCardSeconds: number;
  /** The stored picture of a scene, by scene id. */
  pictures?: ReadonlyMap<string, string>;
}): MotionSpec {
  const { voiceAssetId: _voice, musicAssetId: _music, ...rest } = input.board;
  const endScene: MotionScene = {
    id: END_CARD_SCENE_ID,
    seconds: input.endCardSeconds,
    kind: MotionSceneKind.End,
    heading: END_CARD_HEADING,
    body: END_CARD_BODY,
    move: MotionMove.Fade,
  };
  const drawn = input.board.scenes.map((scene) =>
    withPicture(scene, input.pictures?.get(scene.id)),
  );
  const scenes = input.endCard ? [...drawn, endScene] : drawn;
  return {
    ...rest,
    height: joinHeight(input.wantedHeight),
    fps: VIDEO_OUTPUT_FPS,
    scenes,
    captions: input.captions,
    ...(input.voiceFileId === null ? {} : { voiceAssetId: input.voiceFileId }),
    ...(input.musicFileId === null ? {} : { musicAssetId: input.musicFileId }),
  };
}

/** A one-scene drawn clip that takes the place of a filmed shot that could not be made. */
export function buildFallbackMotionSpec(input: {
  shape: VideoShape;
  wantedHeight: number;
  language: string;
  heading: string;
  body: string;
  seconds: number;
}): MotionSpec {
  return {
    version: 1,
    shape: input.shape,
    height: joinHeight(input.wantedHeight),
    fps: VIDEO_OUTPUT_FPS,
    style: 'story',
    language: input.language,
    scenes: [
      {
        id: 'fallback',
        seconds: input.seconds,
        kind: 'text',
        heading: input.heading,
        body: input.body,
        move: 'fade',
      },
    ],
    captions: false,
  } as MotionSpec;
}
