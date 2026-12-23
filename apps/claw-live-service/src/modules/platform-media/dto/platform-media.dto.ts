import { z } from 'zod';

import {
  MEDIA_LINK_LANGUAGE_PATTERN,
  MEDIA_LINK_URL_MAX_CHARS,
  MEDIA_LINK_USER_ID_PATTERN,
} from '../../media-links/constants/media-link.constants';
import { PlatformMediaFormat } from '../enums/platform-media-format.enum';

export const platformMediaDeliverSchema = z
  .object({
    userId: z.string().regex(MEDIA_LINK_USER_ID_PATTERN),
    url: z.string().min(1).max(MEDIA_LINK_URL_MAX_CHARS),
    format: z.nativeEnum(PlatformMediaFormat),
    /** The user said they may use this content. Without it nothing is read. */
    rightsConfirmed: z.boolean(),
    /** The user's language (`ar`, `zh-CN`): the language of a refusal and of preferred captions. */
    language: z.string().regex(MEDIA_LINK_LANGUAGE_PATTERN).default('en'),
  })
  .strict();
