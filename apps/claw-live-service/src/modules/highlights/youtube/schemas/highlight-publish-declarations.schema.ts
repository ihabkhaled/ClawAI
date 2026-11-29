import { z } from 'zod';

/** `highlight_jobs.publish_defaults`, read back. Unanswered stays null. */
export const highlightPublishDeclarationsSchema = z.object({
  madeForKids: z.boolean().nullable().optional(),
  paidPromotion: z.boolean().nullable().optional(),
  syntheticMedia: z.boolean().nullable().optional(),
  notifySubscribers: z.boolean().optional(),
});
