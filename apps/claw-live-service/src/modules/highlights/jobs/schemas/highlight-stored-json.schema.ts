import { z } from 'zod';

/** `highlight_jobs.publish_defaults`. */
export const highlightStoredDeclarationsSchema = z.object({
  madeForKids: z.boolean().nullable(),
  paidPromotion: z.boolean().nullable(),
  syntheticMedia: z.boolean().nullable(),
  notifySubscribers: z.boolean().optional(),
});
