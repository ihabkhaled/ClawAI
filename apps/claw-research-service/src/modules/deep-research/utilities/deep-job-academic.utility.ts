import {
  PlatformAccessMethod,
  PlatformApiKind,
  PlatformCategory,
  type ResearchPlatform,
  ResearchSourceType,
} from '../../../generated/prisma';
import {
  DEEP_JOB_OPEN_SOCIAL_KINDS,
  DEEP_JOB_OPEN_SOCIAL_PLATFORMS,
} from '../constants/deep-job-open-social.constants';
import { DEEP_JOB_ACADEMIC_PLATFORMS } from '../constants/deep-research.constants';
import type { DeepJobAcademicFound, DeepJobSearchPhase } from '../types/deep-research.types';

/** The enabled academic platforms with an official API, in the registry's priority order. */
export function academicPlatformsOf(platforms: readonly ResearchPlatform[]): ResearchPlatform[] {
  return platforms
    .filter(
      (platform) =>
        platform.category === PlatformCategory.ACADEMIC &&
        platform.accessMethod === PlatformAccessMethod.OFFICIAL_API,
    )
    .slice(0, DEEP_JOB_ACADEMIC_PLATFORMS);
}

/**
 * The enabled open-social API rows (Bluesky, Mastodon and Lemmy instances) a job asks in its academic round, at most
 * `DEEP_JOB_OPEN_SOCIAL_PLATFORMS`, one of each kind first so no network crowds out another (registry priority order
 * inside a kind). Chat research never reads these rows (`PlatformSearchService.loadEnabled` leaves them out).
 */
export function openSocialPlatformsOf(platforms: readonly ResearchPlatform[]): ResearchPlatform[] {
  const rows = platforms.filter(
    (platform) =>
      platform.accessMethod === PlatformAccessMethod.OFFICIAL_API &&
      platform.apiKind !== null &&
      DEEP_JOB_OPEN_SOCIAL_KINDS.has(platform.apiKind),
  );
  const firsts = rows.filter(
    (platform) => rows.find((other) => other.apiKind === platform.apiKind) === platform,
  );
  const rest = rows.filter((platform) => !firsts.includes(platform));
  return [...firsts, ...rest].slice(0, DEEP_JOB_OPEN_SOCIAL_PLATFORMS);
}

/** How a fair selection counts a platform's results: Lemmy is a forum, Bluesky and Mastodon are social, the rest academic. */
export function sourceTypeOfPlatform(
  platform: Pick<ResearchPlatform, 'apiKind'> | undefined,
): ResearchSourceType {
  if (platform?.apiKind === PlatformApiKind.LEMMY_SEARCH) {
    return ResearchSourceType.FORUM;
  }
  return platform?.apiKind !== undefined &&
    platform.apiKind !== null &&
    DEEP_JOB_OPEN_SOCIAL_KINDS.has(platform.apiKind)
    ? ResearchSourceType.SOCIAL
    : ResearchSourceType.ACADEMIC;
}

/** Adds the academic hits to the slice's searches; they count neither as dry nor as failed. */
export function withAcademicHits(
  phase: DeepJobSearchPhase,
  found: DeepJobAcademicFound,
): DeepJobSearchPhase {
  return {
    ...phase,
    hits: [...phase.hits, ...found.hits],
    providersUsed: [...phase.providersUsed, ...found.providersUsed],
  };
}
