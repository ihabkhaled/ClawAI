import { VideoProjectKind, type VideoShot, VideoShotKind } from '../../../generated/prisma';
import {
  MUSIC_SCENE_ID,
  RETRY_KEY_PREFIX,
  UNIT_MUSIC_REF,
  UNIT_VOICE_REF,
  VIDEO_OUTPUT_FPS,
  VOICE_SCENE_ID,
} from '../constants/video-project-runtime.constants';
import type {
  BuiltPlan,
  CreateRefusalCode,
  CreateRefused,
  CreateVideoRequest,
  SaveProjectInput,
  StoredVideoPlan,
} from '../types/video-project-plan.types';
import type { VideoProjectSettings } from '../types/video-project-settings.types';
import type { NewProject, NewShotRow } from '../types/video-project-store.types';
import type { MoneyQuote, VideoUnits } from '../types/video-ports.types';
import { addMinutes } from './video-project-day.utility';

/** A refusal of a create: a code, the key of the words the card shows, and the numbers the words use. */
export function refuse(
  code: CreateRefusalCode,
  params: Record<string, string | number> = {},
): CreateRefused {
  return { ok: false, refusal: { code, textKey: `video.refusal.${code}`, params } };
}

function shapeIsOn(shape: CreateVideoRequest['shape'], settings: VideoProjectSettings): boolean {
  switch (shape) {
    case '16:9':
      return settings.shapes.landscape;
    case '9:16':
      return settings.shapes.portrait;
    case '1:1':
      return settings.shapes.square;
  }
}

/** The refusals that need nothing but the request and the numbers: the switch, the look, the shape, the length. */
export function earlyRefusal(
  request: CreateVideoRequest,
  settings: VideoProjectSettings,
): CreateRefused | null {
  if (!settings.projectsEnabled) return refuse('OFF');
  if (request.look === 'FILMED' ? !settings.filmedEnabled : !settings.drawnEnabled) {
    return refuse('LOOK_OFF');
  }
  if (!shapeIsOn(request.shape, settings)) return refuse('SHAPE_OFF');
  return request.seconds > settings.maxSeconds
    ? refuse('TOO_LONG', { max: settings.maxSeconds })
    : null;
}

/** The kept rows of an old project by the key a new row looks them up with. */
export function reusedByKey(reuse: readonly VideoShot[]): Map<string, VideoShot> {
  return new Map(reuse.map((shot) => [`${shot.kind}:${shot.sceneId}`, shot]));
}

/** Only what is bought again is priced: reused clips were paid by the earlier project. */
export function pricedUnits(
  plan: StoredVideoPlan,
  reusedBy: ReadonlyMap<string, VideoShot>,
): VideoUnits {
  return {
    shots: plan.units.shots.filter((unit) => !reusedBy.has(`${VideoShotKind.FILMED}:${unit.ref}`)),
    pictures: plan.units.pictures,
    voice: reusedBy.has(`${VideoShotKind.VOICE}:${VOICE_SCENE_ID}`) ? null : plan.units.voice,
    music: reusedBy.has(`${VideoShotKind.MUSIC}:${MUSIC_SCENE_ID}`) ? null : plan.units.music,
  };
}

function refOfRow(row: NewShotRow): string {
  switch (row.kind) {
    case VideoShotKind.VOICE:
      return UNIT_VOICE_REF;
    case VideoShotKind.MUSIC:
      return UNIT_MUSIC_REF;
    default:
      return row.sceneId;
  }
}

function reusedPart(kept: VideoShot | undefined): Pick<NewShotRow, 'reused'> {
  const outputFileId = kept?.outputFileId ?? null;
  const keepUntil = kept?.keepUntil ?? null;
  return kept === undefined || outputFileId === null || keepUntil === null
    ? {}
    : {
        reused: { outputFileId, outputBytes: kept.outputBytes, outputMs: kept.outputMs, keepUntil },
      };
}

/** The rows of the plan with what each one was quoted, and the kept clip of an old project where one is used again. */
export function quotedRows(
  built: BuiltPlan,
  reusedBy: ReadonlyMap<string, VideoShot>,
  quote: Extract<MoneyQuote, { ok: true }>,
): NewShotRow[] {
  return built.rows.map((row) => {
    const line = quote.lines.find((entry) => entry.ref === refOfRow(row));
    return {
      ...row,
      quotedMicroUsd: line?.chargeMicroUsd ?? 0,
      ...reusedPart(reusedBy.get(`${row.kind}:${row.sceneId}`)),
    };
  });
}

/** Who pays for the video, as stored on the project. */
export function payerOf(isFreeVideo: boolean, priceMicroUsd: number): string {
  if (isFreeVideo) return 'PLAN_FREE_COUNT';
  return priceMicroUsd > 0 ? 'CREDIT' : 'NONE';
}

/** The row to write for a new project. */
export function newProjectData(input: {
  save: SaveProjectInput;
  plan: StoredVideoPlan;
  rows: NewShotRow[];
  isFreeVideo: boolean;
  priceMicroUsd: number;
  now: Date;
  settings: VideoProjectSettings;
}): NewProject {
  const { save, plan, now } = input;
  const request = save.request;
  return {
    userId: save.userId,
    idempotencyKey:
      request?.idempotencyKey ??
      `${RETRY_KEY_PREFIX}${save.from?.id ?? ''}:${String(now.getTime())}`,
    ...(request?.threadId === undefined ? {} : { threadId: request.threadId }),
    ...(request?.userMessageId === undefined ? {} : { messageId: request.userMessageId }),
    kind: plan.look === 'FILMED' ? VideoProjectKind.FILMED : VideoProjectKind.DRAWN,
    title: request?.title ?? save.from?.title ?? null,
    spec: plan,
    shape: plan.storyboard.shape,
    height: save.height,
    fps: VIDEO_OUTPUT_FPS,
    targetSeconds: save.built.targetSeconds,
    language: request?.language ?? save.from?.language ?? null,
    captions: save.captions,
    retryOfId: save.from?.id ?? null,
    payer: payerOf(input.isFreeVideo, input.priceMicroUsd),
    endCard: input.isFreeVideo,
    quotedMicroUsd: input.isFreeVideo ? 0 : input.priceMicroUsd,
    quoteExpiresAt: addMinutes(now, input.settings.quoteValidMinutes),
    shots: input.rows,
  };
}

/**
 * The storyboard without its spoken lines, for a video that will have no voice (none asked, none can be made, or the
 * free video). A story the writer made with narration is kept as a silent film instead of being refused.
 */
export function withoutSpokenLines(storyboard: unknown): unknown {
  if (typeof storyboard !== 'object' || storyboard === null) return storyboard;
  const strip = (items: unknown): unknown =>
    Array.isArray(items)
      ? items.map((item: unknown) => {
          if (typeof item !== 'object' || item === null) return item;
          const { say: _say, ...rest } = item as Record<string, unknown>;
          return rest;
        })
      : items;
  const board = storyboard as Record<string, unknown>;
  return {
    ...board,
    ...('shots' in board ? { shots: strip(board['shots']) } : {}),
    ...('scenes' in board ? { scenes: strip(board['scenes']) } : {}),
  };
}

/** Every piece of text of a storyboard, for the safety screen: prompts, spoken lines, descriptions, scene text. */
export function textsOf(storyboard: unknown): string[] {
  if (typeof storyboard === 'string') return [storyboard];
  if (Array.isArray(storyboard)) return storyboard.flatMap((item: unknown) => textsOf(item));
  if (typeof storyboard !== 'object' || storyboard === null) return [];
  return Object.values(storyboard).flatMap((value: unknown) => textsOf(value));
}
