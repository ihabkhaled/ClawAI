import { z } from 'zod';
import {
  TRANSCRIBE_MEDIA_MAX_BASE64_LENGTH,
  TRANSCRIBE_MEDIA_MAX_COST_MICRO_USD,
  TRANSCRIBE_MEDIA_MAX_SECONDS,
} from '../constants/transcribe-media.constants';

/** ADR-251 — one linked recording, read at the platform's cost within the caller's caps. */
export const transcribeMediaSchema = z
  .object({
    /** The caller's trace id (its job id). */
    requestId: z
      .string()
      .min(1)
      .max(200)
      .regex(/^[A-Za-z0-9:._-]+$/),
    /** From the address's path: the extension picks audio or video. Never used as a file path. */
    fileName: z.string().min(1).max(512),
    mimeType: z.string().min(1).max(127),
    contentBase64: z.string().min(1).max(TRANSCRIBE_MEDIA_MAX_BASE64_LENGTH),
    maxSeconds: z.number().int().min(1).max(TRANSCRIBE_MEDIA_MAX_SECONDS),
    maxCostMicroUsd: z.number().int().min(0).max(TRANSCRIBE_MEDIA_MAX_COST_MICRO_USD),
  })
  .strict();

export type TranscribeMediaDto = z.infer<typeof transcribeMediaSchema>;
