import { z } from 'zod';

import {
  MEDIA_LINK_LANGUAGE_PATTERN,
  MEDIA_LINK_MAX_LANGUAGES,
  MEDIA_LINK_MAX_REQUEST_SECONDS,
  MEDIA_LINK_MAX_URLS,
  MEDIA_LINK_URL_MAX_CHARS,
  MEDIA_LINK_USER_ID_PATTERN,
} from '../constants/media-link.constants';

const userId = z.string().regex(MEDIA_LINK_USER_ID_PATTERN);
const url = z.string().min(1).max(MEDIA_LINK_URL_MAX_CHARS);

export const mediaLinkDescribeSchema = z
  .object({
    userId,
    urls: z.array(url).min(1).max(MEDIA_LINK_MAX_URLS),
    preferredLanguages: z
      .array(
        z
          .string()
          .regex(MEDIA_LINK_LANGUAGE_PATTERN)
          .transform((value) => (value.split('-')[0] ?? '').toLowerCase()),
      )
      .max(MEDIA_LINK_MAX_LANGUAGES),
  })
  .strict();

export const mediaLinkFetchSchema = z
  .object({
    userId,
    url,
    // 0: a picture only.
    maxDurationSeconds: z.number().int().min(0).max(MEDIA_LINK_MAX_REQUEST_SECONDS),
  })
  .strict();
