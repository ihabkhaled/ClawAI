import {
  PlatformAccessMethod,
  PlatformCategory,
  type ResearchPlatform,
} from '../../../generated/prisma';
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
