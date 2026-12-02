import { HighlightErrorCode } from '@claw/shared-types';
import { z } from 'zod';

import { HIGHLIGHT_PROBE_CACHEABLE_FAILURES } from '../constants/highlight-probe-resilience.constants';
import { HIGHLIGHT_PROBE_RAW_TITLE_MAX_CHARS } from '../constants/highlight-source.constants';

/** What the cache holds. It is read back with `safeParse`: a bad or foreign value is a miss. */
export const highlightProbeCacheEntrySchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    facts: z.object({
      durationMs: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
      title: z.string().max(HIGHLIGHT_PROBE_RAW_TITLE_MAX_CHARS).nullable(),
      width: z.number().positive().nullable(),
      height: z.number().positive().nullable(),
      reportedBytes: z.number().positive().nullable(),
    }),
  }),
  z.object({
    ok: z.literal(false),
    code: z
      .nativeEnum(HighlightErrorCode)
      .refine((code) => HIGHLIGHT_PROBE_CACHEABLE_FAILURES.has(code)),
  }),
]);
