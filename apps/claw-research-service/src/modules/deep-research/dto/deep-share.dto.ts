import { z } from 'zod';

import { DEEP_SHARE_LIFETIME_HOURS } from '../constants/deep-share.constants';

export const createDeepShareSchema = z
  .object({
    expiresInHours: z.union([z.null(), ...DEEP_SHARE_LIFETIME_HOURS.map((h) => z.literal(h))]),
  })
  .strict();

export type CreateDeepShareDto = z.infer<typeof createDeepShareSchema>;

/** The token travels in the body, never in a URL, so no access log holds it. */
export const readDeepShareSchema = z.object({ token: z.string().max(200) }).strict();

export type ReadDeepShareDto = z.infer<typeof readDeepShareSchema>;
