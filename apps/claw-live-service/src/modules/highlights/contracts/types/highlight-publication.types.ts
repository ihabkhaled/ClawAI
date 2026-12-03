import type { LivePlatform } from '../../../../generated/prisma';

export type HighlightAvailabilityQuery = {
  userId: string;
  /** A YOUTUBE source is offered an upload only with `ownJob` (ADR-258, ADR-260); otherwise SOURCE_IS_YOUTUBE. */
  sourcePlatform: LivePlatform | null;
  /**
   * The user's own video is in question: a finished job they own (ADR-258), or a link they are checking or
   * creating a job for (ADR-260). The owner of the video is proven when an upload is asked for, so a
   * YouTube source is offered the upload whenever the user has a working connected channel.
   */
  ownJob?: boolean;
};
