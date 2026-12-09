import { z } from 'zod';

import {
  ACTIVITY_FEED_DEFAULT_LIMIT,
  ACTIVITY_FEED_MAX_LIMIT,
} from '../constants/activity-feed.constants';

/** A cursor is `<ISO time>|<row id>`, the last row the caller already has. Absent means "from the start of the lookback". */
const cursorSchema = z
  .string()
  .max(100)
  .regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\|[A-Za-z0-9-]{1,64}$/);

export const activityFeedQuerySchema = z.strictObject({
  invocationsAfter: cursorSchema.optional(),
  serversAfter: cursorSchema.optional(),
  /** First read only: skip rows older than this, so a fresh watchdog does not replay the whole table. */
  since: z.string().datetime().optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(ACTIVITY_FEED_MAX_LIMIT)
    .default(ACTIVITY_FEED_DEFAULT_LIMIT),
});
export type ActivityFeedQuery = z.infer<typeof activityFeedQuerySchema>;
