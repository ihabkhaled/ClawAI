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
  VIDEO_OUTPUT_FPS,
} from '../constants/video-project-runtime.constants';
import type { CaptionCue } from '../types/video-project-captions.types';
import type { FilmedBoard, VideoShape } from '../types/video-project-plan.types';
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
  const scenes = input.endCard ? [...input.board.scenes, endScene] : input.board.scenes;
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
