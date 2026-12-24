import { z } from 'zod';

import {
  MEDIA_LANGUAGE_MAX_CHARS,
  MEDIA_MODEL_HINT_MAX_CHARS,
  MEDIA_PROMPT_MAX_CHARS,
  MEDIA_SPEED,
  MEDIA_STYLE_MAX_CHARS,
  MEDIA_VIDEO_HEIGHTS,
  MEDIA_VIDEO_SECONDS,
  MEDIA_VOICE_MAX_CHARS,
} from '../constants/media-tools.constants';
import { MediaKind } from '../enums/media-kind.enum';
import { VideoSceneCount } from '../enums/video-scene-count.enum';

const promptSchema = z.string().trim().min(1).max(MEDIA_PROMPT_MAX_CHARS);
const modelSchema = z
  .string()
  .trim()
  .min(1)
  .max(MEDIA_MODEL_HINT_MAX_CHARS)
  .optional()
  .catch(undefined);

/**
 * What a chat model may send each media tool. A bad OPTIONAL field is dropped (`catch`) so a
 * wrong size word never costs the user their image; a bad or empty prompt is an error.
 */
export const MEDIA_TOOL_ARG_SCHEMA: ReadonlyMap<
  MediaKind,
  z.ZodType<Record<string, unknown>>
> = new Map<MediaKind, z.ZodType<Record<string, unknown>>>([
  [
    MediaKind.IMAGE,
    z.object({
      prompt: promptSchema,
      size: z.enum(['square', 'portrait', 'landscape']).optional().catch(undefined),
      quality: z.enum(['standard', 'low']).optional().catch(undefined),
      model: modelSchema,
    }),
  ],
  [
    MediaKind.VIDEO,
    z.object({
      prompt: promptSchema,
      durationSeconds: z.coerce
        .number()
        .int()
        .min(MEDIA_VIDEO_SECONDS.min)
        .max(MEDIA_VIDEO_SECONDS.max)
        .optional()
        .catch(undefined),
      aspectRatio: z.enum(['16:9', '9:16']).optional().catch(undefined),
      heightPixels: z.coerce
        .number()
        .refine((height) => MEDIA_VIDEO_HEIGHTS.includes(height))
        .optional()
        .catch(undefined),
      scenes: z.enum(VideoSceneCount).optional().catch(undefined),
      model: modelSchema,
    }),
  ],
  [
    MediaKind.AUDIO,
    z.object({
      prompt: promptSchema,
      kind: z.enum(['SPEECH', 'MUSIC']).optional().catch(undefined),
      voice: z.string().trim().min(1).max(MEDIA_VOICE_MAX_CHARS).optional().catch(undefined),
      format: z.enum(['mp3', 'wav']).optional().catch(undefined),
      language: z.string().trim().min(1).max(MEDIA_LANGUAGE_MAX_CHARS).optional().catch(undefined),
      speed: z.coerce
        .number()
        .min(MEDIA_SPEED.min)
        .max(MEDIA_SPEED.max)
        .optional()
        .catch(undefined),
      style: z.string().trim().min(1).max(MEDIA_STYLE_MAX_CHARS).optional().catch(undefined),
      instrumental: z.boolean().optional().catch(undefined),
      model: modelSchema,
    }),
  ],
]);
