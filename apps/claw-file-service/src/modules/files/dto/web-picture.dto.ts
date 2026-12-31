import { z } from 'zod';

import {
  WEB_PICTURE_MAX_COPY_BYTES,
  WEB_PICTURE_MAX_URL_CHARS,
} from '../constants/web-picture.constants';

/** `POST /internal/files/read-web-picture` (service token): a picture address found on a cited page. */
export const readWebPictureSchema = z
  .object({ url: z.string().min(1).max(WEB_PICTURE_MAX_URL_CHARS) })
  .strict();

/** `POST /internal/files/store-web-picture` (service token): a copy `read-web-picture` made, scanned again here. */
export const storeWebPictureSchema = z
  .object({
    userId: z.string().trim().min(1).max(128),
    base64: z
      .string()
      .min(1)
      .max(Math.ceil(WEB_PICTURE_MAX_COPY_BYTES / 3) * 4),
  })
  .strict();

export type ReadWebPictureDto = z.infer<typeof readWebPictureSchema>;
export type StoreWebPictureDto = z.infer<typeof storeWebPictureSchema>;
