import { MotionSceneKind, type MotionSpec } from '@claw/shared-convert';

import { VideoShotKind } from '../../../generated/prisma';
import {
  MUSIC_PROMPT_MAX_CHARS,
  MUSIC_SCENE_ID,
  PICTURE_PROMPT_LEAD,
  UNIT_MUSIC_REF,
  UNIT_PICTURE_REF_PREFIX,
  UNIT_VOICE_REF,
  VENDOR_PROMPT_MAX_CHARS,
  VIDEO_PICTURE_MODEL,
  VIDEO_PICTURE_PROVIDER,
  VOICE_SCENE_ID,
} from '../constants/video-project-runtime.constants';
import type { BuildPlanInput, BuiltPlan, FilmedBoard } from '../types/video-project-plan.types';
import type { VideoUnits } from '../types/video-ports.types';
import type { NewShotRow } from '../types/video-project-store.types';
import { ladderFor, rungHeight, rungPriceKey } from './video-project-ladder.utility';

/** The words each shot or scene says, in order. */
export function narrationLines(board: FilmedBoard | MotionSpec): string[] {
  const parts = 'shots' in board ? board.shots : board.scenes;
  return parts.map((part) => part.say?.trim() ?? '').filter((line) => line.length > 0);
}

/** A shot's vendor prompt: its own words, then the people and the place it names, cut to a limit. */
export function shotPrompt(board: FilmedBoard, shotId: string): string {
  const shot = board.shots.find((item) => item.id === shotId);
  if (shot === undefined) return '';
  const people = shot.characterIds
    .map((id) => board.characters.find((item) => item.id === id)?.description)
    .filter((value): value is string => value !== undefined);
  const place = board.places.find((item) => item.id === shot.placeId)?.description;
  const parts = [
    shot.prompt,
    ...(people.length > 0 ? [`People: ${people.join('; ')}.`] : []),
    ...(place === undefined ? [] : [`Place: ${place}.`]),
  ];
  return parts.join(' ').slice(0, VENDOR_PROMPT_MAX_CHARS);
}

export function musicPromptFor(title: string | undefined, language: string): string {
  const subject = title === undefined || title.trim() === '' ? 'a short video' : title.trim();
  return `Quiet instrumental background music for ${subject}. No singing. Language of the video: ${language}.`.slice(
    0,
    MUSIC_PROMPT_MAX_CHARS,
  );
}

export function boardSeconds(board: FilmedBoard | MotionSpec): number {
  return 'shots' in board
    ? board.shots.reduce((sum, shot) => sum + shot.seconds, 0)
    : board.scenes.reduce((sum, scene) => sum + scene.seconds, 0);
}

/** The drawn scenes that get a generated picture: plain text scenes, the first few in order. */
export function pictureScenes(board: FilmedBoard | MotionSpec, most: number): MotionSpec['scenes'] {
  return 'shots' in board
    ? []
    : board.scenes
        .filter((scene) => scene.kind === MotionSceneKind.Text && scene.assetId === undefined)
        .slice(0, most);
}

/** A picture's prompt: a fixed lead, then the words the scene shows (already screened with the storyboard). */
export function picturePrompt(scene: MotionSpec['scenes'][number]): string {
  return [PICTURE_PROMPT_LEAD, scene.heading, scene.body]
    .filter((part): part is string => part !== undefined)
    .join(' ')
    .slice(0, VENDOR_PROMPT_MAX_CHARS);
}

/**
 * The rows of a new project and the units its price is asked for. Filmed shots start on the first vendor of the
 * ladder; the units name that vendor's price row, so what the user is quoted is what the first try costs.
 */
export function buildPlan(input: BuildPlanInput): BuiltPlan {
  const rows: NewShotRow[] = [];
  const units: VideoUnits = { shots: [], pictures: [], voice: null, music: null };
  const first = ladderFor(input.best)[0];
  if (input.look === 'FILMED' && 'shots' in input.board) {
    if (first === undefined) throw new RangeError('the film ladder is empty');
    const height = rungHeight(first, input.wantedHeight);
    const priceKey = rungPriceKey(first, input.wantedHeight);
    const board = input.board;
    for (const [index, shot] of board.shots.entries()) {
      rows.push({
        sceneId: shot.id,
        position: index,
        kind: VideoShotKind.FILMED,
        provider: first.provider,
        model: first.model,
        priceKey,
        seconds: shot.seconds,
        height,
        prompt: shotPrompt(board, shot.id),
        referenceFileIds: shot.assetIds,
        quotedMicroUsd: 0,
      });
      units.shots.push({
        ref: shot.id,
        provider: first.provider,
        priceKey,
        seconds: shot.seconds,
        references: shot.assetIds.length,
      });
    }
  }
  for (const scene of pictureScenes(input.board, input.pictures ?? 0)) {
    rows.push({
      sceneId: scene.id,
      position: rows.length,
      kind: VideoShotKind.PICTURE,
      provider: VIDEO_PICTURE_PROVIDER,
      model: VIDEO_PICTURE_MODEL,
      seconds: 0,
      prompt: picturePrompt(scene),
      quotedMicroUsd: 0,
    });
    units.pictures.push({ ref: `${UNIT_PICTURE_REF_PREFIX}${scene.id}`, count: 1 });
  }
  const lines = narrationLines(input.board);
  const narration = input.voice && lines.length > 0 ? lines.join(' ') : null;
  const position = rows.length;
  const voiceNotice =
    input.voiceNotice ??
    (input.voiceAsked === true && narration === null ? 'voiceNotMade' : undefined);
  if (narration !== null) {
    rows.push({
      sceneId: VOICE_SCENE_ID,
      position,
      kind: VideoShotKind.VOICE,
      seconds: 0,
      quotedMicroUsd: 0,
    });
    units.voice = { ref: UNIT_VOICE_REF, characters: narration.length };
  }
  const musicPrompt = input.music ? musicPromptFor(input.title, input.language) : null;
  if (musicPrompt !== null) {
    rows.push({
      sceneId: MUSIC_SCENE_ID,
      position: position + 1,
      kind: VideoShotKind.MUSIC,
      seconds: 0,
      quotedMicroUsd: 0,
    });
    units.music = { ref: UNIT_MUSIC_REF, units: 1 };
  }
  return {
    plan: {
      version: 1,
      look: input.look,
      best: input.best,
      storyboard: input.board,
      units,
      vendorLines: {},
      voiceText: narration,
      ...(voiceNotice === undefined ? {} : { voiceNotice }),
      musicPrompt,
    },
    rows,
    targetSeconds: boardSeconds(input.board),
    narration,
  };
}
