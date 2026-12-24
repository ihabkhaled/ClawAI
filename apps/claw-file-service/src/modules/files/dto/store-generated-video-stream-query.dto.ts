import { z } from 'zod';

import {
  GENERATED_VIDEO_FILENAME_MAX_LENGTH,
  GENERATED_VIDEO_MIME_TYPES,
} from '../constants/generated-video.constants';

/**
 * Query of `POST /internal/files/store-generated-video-stream` (service token). The body is the raw clip; who owns
 * it and what it is called travel here. The type is the allow-list of `store-generated-video`, and the bytes are
 * still judged by what they are, not by this claim.
 */
export const storeGeneratedVideoStreamQuerySchema = z
  .object({
    userId: z.string().trim().min(1).max(128),
    filename: z.string().trim().min(1).max(GENERATED_VIDEO_FILENAME_MAX_LENGTH),
    mimeType: z.enum(GENERATED_VIDEO_MIME_TYPES),
  })
  .strict();

export type StoreGeneratedVideoStreamQueryDto = z.infer<
  typeof storeGeneratedVideoStreamQuerySchema
>;
