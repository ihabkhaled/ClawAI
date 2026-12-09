import { z } from 'zod';

import {
  PLATFORM_CONTENT_MAX_TIMEOUT_MS,
  PLATFORM_CONTENT_MAX_URL_CHARS,
  PLATFORM_CONTENT_MIN_TIMEOUT_MS,
} from '../constants/platform-content.constants';

/** One public link for a sibling service (chat-service). Only ever accepted behind ServiceTokenGuard. */
export const readPlatformContentSchema = z
  .object({
    url: z.string().min(1).max(PLATFORM_CONTENT_MAX_URL_CHARS),
    userId: z.string().min(1).max(64),
    timeoutMs: z
      .number()
      .int()
      .min(PLATFORM_CONTENT_MIN_TIMEOUT_MS)
      .max(PLATFORM_CONTENT_MAX_TIMEOUT_MS)
      .optional(),
  })
  .strict();

export type ReadPlatformContentDto = z.infer<typeof readPlatformContentSchema>;
