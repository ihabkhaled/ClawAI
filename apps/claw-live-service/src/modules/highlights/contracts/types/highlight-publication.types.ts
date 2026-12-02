import type { LivePlatform } from '../../../../generated/prisma';

export type HighlightAvailabilityQuery = {
  userId: string;
  /** A YOUTUBE link being checked or created is never uploaded (ADR-258 allows only a finished job's own video). */
  sourcePlatform: LivePlatform | null;
  /** The question is about a finished job the user owns, not about a link being checked. */
  ownJob?: boolean;
};
