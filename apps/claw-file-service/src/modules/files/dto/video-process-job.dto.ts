import { z } from 'zod';
import {
  STT_CONTEXT_WIRE_MAX_CHARS,
  STT_LANGUAGE_HINT_WIRE_MAX_CHARS,
} from '../constants/stt-accuracy.constants';

/**
 * The fields `VideoProcessingManager` needs off the bus. Narrower than
 * `FileVideoProcessRequestedPayload` on purpose, like `transcribeJobSchema`:
 * the job re-reads the row, so a redelivered message cannot make it act on a
 * stale description of the file.
 */
export const videoProcessJobSchema = z.object({
  fileId: z.string().min(1),
  userId: z.string().min(1),
  // The publisher's ISO time (BaseEventPayload), for the queue-wait metric only.
  timestamp: z.string().max(64).optional(),
  sttLanguageHint: z.string().max(STT_LANGUAGE_HINT_WIRE_MAX_CHARS).optional(),
  sttContext: z.string().max(STT_CONTEXT_WIRE_MAX_CHARS).optional(),
});

export type VideoProcessJobDto = z.infer<typeof videoProcessJobSchema>;
