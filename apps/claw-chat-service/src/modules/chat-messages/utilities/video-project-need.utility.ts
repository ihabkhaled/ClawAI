import { HttpStatus } from '@nestjs/common';
import type { VideoMediaIntentPayload } from '@claw/shared-types';
import { readVideoRequest } from '@claw/shared-utilities';

import {
  FILM_SHOT_MAX_SECONDS,
  FILM_SHOT_MIN_SECONDS,
} from '../../video-director/constants/video-director.constants';
import { MediaKind } from '../enums/media-kind.enum';
import { VideoProjectLookKind } from '../enums/video-project-look.enum';
import type { AssembledContext } from '../types/context.types';
import type { MediaToolArgs } from '../types/media-tools.types';
import { latestUserTurnText } from './quoted-turn.utility';
import { authoritativeTurnIntent } from './turn-intent.utility';

/** What one plain clip cannot give: a voice over, music, or a drawn look. */
export function asksBeyondOneClip(media: VideoMediaIntentPayload | undefined): boolean {
  if (media === undefined) return false;
  if (media.voice === true || media.music === true) return true;
  if (media.look === VideoProjectLookKind.DRAWN) return true;
  // A style belongs to the drawing engine; on footage the user called filmed it is only a mood.
  return media.style !== undefined && media.look !== VideoProjectLookKind.FILMED;
}

/**
 * A video tool call carries what the user said, not what the calling model remembered of it: the seconds, size and
 * shape of their words (else the router's reading) replace the model's, which may be missing or outside the schema.
 */
export function withAskedClipWishes(args: MediaToolArgs, context: AssembledContext): MediaToolArgs {
  if (args.kind !== MediaKind.VIDEO) return args;
  const asked = readVideoRequest(latestUserTurnText(context.threadMessages) ?? '');
  const media = authoritativeTurnIntent(context.turnIntent)?.media;
  return {
    ...args,
    durationSeconds: asked.requestedSeconds ?? media?.seconds ?? args.durationSeconds,
    aspectRatio: asked.shape ?? media?.shape ?? args.aspectRatio,
    heightPixels: asked.requestedHeight ?? media?.height ?? args.heightPixels,
  };
}

/** A tool call that one clip cannot answer: a voice, music, a drawn look, several scenes, or too many seconds. */
export function toolCallNeedsProject(args: MediaToolArgs, context: AssembledContext): boolean {
  if (args.kind !== MediaKind.VIDEO) return false;
  const media = authoritativeTurnIntent(context.turnIntent)?.media;
  return (
    asksBeyondOneClip(media) ||
    args.severalScenes === true ||
    (args.durationSeconds ?? 0) > FILM_SHOT_MAX_SECONDS
  );
}

/**
 * image-service refused the length, and the length is above what every filming vendor can at least make, so it is
 * more than one clip holds (a too short ask is refused in words and never stretched into a project).
 */
export function isTooLongForOneClip(
  status: number,
  data: unknown,
  seconds: number | undefined,
): boolean {
  if (status !== Number(HttpStatus.BAD_REQUEST) || seconds === undefined) return false;
  if (typeof data !== 'object' || data === null) return false;
  return (
    Reflect.get(data, 'code') === 'VIDEO_LENGTH_NOT_SUPPORTED' && seconds > FILM_SHOT_MIN_SECONDS
  );
}
