import { z } from 'zod';

import {
  PAGE_PICTURE_MAX_URL_CHARS,
  PAGE_PICTURES_MAX_URLS,
} from '../constants/page-picture.constants';

/** The cited pages of one answer. A page that is not http(s) or not in the cache is simply not answered. */
export const pagePicturesSchema = z
  .object({
    urls: z
      .array(z.string().min(1).max(PAGE_PICTURE_MAX_URL_CHARS))
      .min(1)
      .max(PAGE_PICTURES_MAX_URLS),
  })
  .strict();

export type PagePicturesDto = z.infer<typeof pagePicturesSchema>;
