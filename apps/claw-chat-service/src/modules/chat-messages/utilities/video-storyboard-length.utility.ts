import { MOTION_SCENE_SECONDS_MAX, MOTION_SCENE_SECONDS_MIN } from '@claw/shared-convert';

import type { Storyboard } from '../../video-director';
import {
  FILM_SHOT_MAX_SECONDS,
  FILM_SHOT_MIN_SECONDS,
} from '../../video-director/constants/video-director.constants';
import type {
  FittedStoryboard,
  PartLength,
  TimedPart,
} from '../types/video-storyboard-length.types';

/**
 * Makes the shots (or drawn scenes) add up to exactly the seconds the user asked, because a writer told "about 5 s"
 * can give two shots of 3. No part is dropped, none goes under the shortest the engine films or the time its spoken
 * line needs, and none over the longest; `seconds` says what was reached.
 */
export function fitStoryboardSeconds(
  storyboard: Storyboard,
  asked: number,
  sayCharsPerSecond: number,
): FittedStoryboard {
  const filmed = 'shots' in storyboard;
  const parts = partsOf(storyboard);
  if (parts.length === 0) return { storyboard, seconds: asked };
  const shortest = filmed ? FILM_SHOT_MIN_SECONDS : MOTION_SCENE_SECONDS_MIN;
  const longest = filmed ? FILM_SHOT_MAX_SECONDS : MOTION_SCENE_SECONDS_MAX;
  const lengths = parts.map((part) => {
    const spoken =
      part.say === undefined ? 0 : Math.ceil(part.say.length / Math.max(1, sayCharsPerSecond));
    return {
      part,
      seconds: part.seconds,
      floor: Math.min(part.seconds, Math.max(shortest, spoken)),
    };
  });
  let total = lengths.reduce((sum, length) => sum + length.seconds, 0);
  while (total !== asked) {
    const step = total > asked ? -1 : 1;
    const next = lengthToChange(lengths, step, longest);
    if (next === undefined) break;
    next.seconds += step;
    total += step;
  }
  const fitted = lengths.map((length) => ({ ...length.part, seconds: length.seconds }));
  return {
    storyboard: { ...storyboard, [filmed ? 'shots' : 'scenes']: fitted } as Storyboard,
    seconds: total,
  };
}

function partsOf(storyboard: Storyboard): readonly TimedPart[] {
  if ('shots' in storyboard) return storyboard.shots;
  return 'scenes' in storyboard ? storyboard.scenes : [];
}

/** The longest part that can still shrink, or the shortest that can still grow. */
function lengthToChange(
  lengths: readonly PartLength[],
  step: number,
  longest: number,
): PartLength | undefined {
  const free = lengths.filter((length) =>
    step < 0 ? length.seconds > length.floor : length.seconds < longest,
  );
  return free.reduce<PartLength | undefined>(
    (chosen, length) =>
      chosen === undefined || (chosen.seconds - length.seconds) * step > 0 ? length : chosen,
    undefined,
  );
}
