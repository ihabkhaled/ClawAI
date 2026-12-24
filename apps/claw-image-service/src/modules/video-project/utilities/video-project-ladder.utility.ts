import { type VideoShot, VideoShotKind } from '../../../generated/prisma';
import { videoPriceKey } from '../../video-generation/utilities/video-price-key.utility';
import {
  FILM_LADDER_BEST,
  FILM_LADDER_NORMAL,
  type FilmRung,
  JOIN_MIN_HEIGHT,
  RATE_LIMITED_PROVIDERS,
} from '../constants/video-project-runtime.constants';

export function ladderFor(best: boolean): readonly FilmRung[] {
  return best ? FILM_LADDER_BEST : FILM_LADDER_NORMAL;
}

/** The size a vendor really makes for the wanted one: the next size up, else the biggest it makes. */
export function rungHeight(rung: FilmRung, wanted: number): number {
  const sorted = [...rung.heights].sort((a, b) => a - b);
  return sorted.find((height) => height >= wanted) ?? sorted.at(-1) ?? wanted;
}

/** The price row of a rung at a wanted height, for example `gemini-omni-1.2-flash@720p`. */
export function rungPriceKey(rung: FilmRung, wanted: number): string {
  return videoPriceKey(rung.model, rungHeight(rung, wanted));
}

/** The size the join engine makes: it has no 360. */
export function joinHeight(wanted: number): 480 | 720 | 1080 {
  const height = Math.max(JOIN_MIN_HEIGHT, wanted);
  if (height >= 1080) return 1080;
  return height >= 720 ? 720 : 480;
}

export function isRateLimited(rung: FilmRung): boolean {
  return RATE_LIMITED_PROVIDERS.includes(rung.provider);
}

/** The ladder rung a shot row stands on, or undefined when the row names a vendor that is no longer in the list. */
export function rungOf(
  shot: Pick<VideoShot, 'rung' | 'provider' | 'model'>,
  best: boolean,
): FilmRung | undefined {
  const rung = ladderFor(best)[shot.rung];
  return rung?.provider === shot.provider && rung.model === shot.model ? rung : undefined;
}

/** The rows that are real filmed shots of the project (not drawn replacements, not voice or music). */
export function filmedRows(shots: readonly VideoShot[]): VideoShot[] {
  return shots.filter((shot) => shot.kind === VideoShotKind.FILMED);
}
