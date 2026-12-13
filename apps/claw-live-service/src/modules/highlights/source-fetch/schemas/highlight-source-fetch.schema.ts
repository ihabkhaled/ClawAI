import { z } from 'zod';

import {
  HIGHLIGHT_SOURCE_FETCH_BOUNDS,
  HIGHLIGHT_SOURCE_FETCH_QUALITIES,
} from '../constants/highlight-source-fetch.constants';

const { maxAttemptsPerJob, maxCallsPerDay, requestTimeoutSeconds, apiTokenMaxLength } =
  HIGHLIGHT_SOURCE_FETCH_BOUNDS;

/** `PUT /highlights/admin/source-fetch`. Strict: an unknown field is refused. The token is write-only. */
export const highlightSourceFetchBodySchema = z.strictObject({
  enabled: z.boolean(),
  apiToken: z.string().min(1).max(apiTokenMaxLength).regex(/^\S+$/u).optional(),
  clearToken: z.boolean().optional(),
  quality: z.literal([...HIGHLIGHT_SOURCE_FETCH_QUALITIES]),
  maxAttemptsPerJob: z.number().int().min(maxAttemptsPerJob.min).max(maxAttemptsPerJob.max),
  maxCallsPerDay: z.number().int().min(maxCallsPerDay.min).max(maxCallsPerDay.max),
  requestTimeoutSeconds: z
    .number()
    .int()
    .min(requestTimeoutSeconds.min)
    .max(requestTimeoutSeconds.max),
});
