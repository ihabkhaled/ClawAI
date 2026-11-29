import { z } from 'zod';

import { LivePlatform } from '../../../../generated/prisma';
import { HIGHLIGHT_SOURCE_URL_MAX_CHARS } from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_PROBE_TITLE_MAX_CHARS } from '../constants/highlight-source.constants';

/** The payload of a probe token. Read only after the signature matched. */
export const highlightProbeClaimsSchema = z.strictObject({
  userId: z.string().min(1).max(128),
  sourceUrl: z.string().min(1).max(HIGHLIGHT_SOURCE_URL_MAX_CHARS),
  platform: z.enum(LivePlatform),
  watchUrl: z.string().min(1).max(HIGHLIGHT_SOURCE_URL_MAX_CHARS),
  sourceIdentity: z.string().regex(/^[\da-f]{64}$/u),
  durationMs: z.number().int().positive(),
  // UTF-16 units: two per code point at most.
  title: z
    .string()
    .max(HIGHLIGHT_PROBE_TITLE_MAX_CHARS * 2)
    .nullable(),
  expiresAtMs: z.number().int().positive(),
});
