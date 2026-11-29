import type { LivePlatform } from '../../../../generated/prisma';

export type HighlightAvailabilityQuery = {
  userId: string;
  /** A YOUTUBE source is never uploaded. */
  sourcePlatform: LivePlatform | null;
};
