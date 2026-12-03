import { z } from 'zod';
import { MAX_FILE_SIZE } from '../types/files.types';

/**
 * Body of `POST /internal/files/store-image` (service token). The owner is named by the calling service
 * (image-service, file-generation); the bytes still go through the full security pipeline. The size
 * ceiling is the upload limit, as base64.
 */
export const storeImageSchema = z.object({
  userId: z.string().trim().min(1).max(128),
  filename: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(127),
  base64Data: z
    .string()
    .min(1)
    .max(Math.ceil(MAX_FILE_SIZE / 3) * 4),
});

export type StoreImageDto = z.infer<typeof storeImageSchema>;
