import type { HighlightYoutubeAvailability } from '@claw/shared-types';

import type { HighlightAvailabilityQuery } from '../types/highlight-publication.types';

/** YouTube publishing seen from the pipeline. Provided by youtube under HIGHLIGHT_PUBLICATION_PORT. */
export type PublicationPort = {
  availability(query: HighlightAvailabilityQuery): Promise<HighlightYoutubeAvailability>;
  /** Queues the uploads a job's auto-upload settings ask for. Returns how many. */
  enqueueForJob(jobId: string): Promise<number>;
  cancelForJob(jobId: string): Promise<void>;
  /**
   * Stops the QUEUED, WAITING_QUOTA and UPLOADING publications of one clip (all its renditions).
   * Called by `DELETE /clips/:id`, which jobs owns, so jobs never writes to the youtube tables. A
   * published video stays on YouTube. Idempotent.
   */
  cancelForClip(clipId: string): Promise<void>;
  /** Revokes the user's Google grants and deletes their linked accounts. Idempotent. */
  purgeUser(userId: string): Promise<void>;
};
