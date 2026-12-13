import { TranscribeChunkPayer } from '@claw/shared-types';
import { z } from 'zod';
import {
  TRANSCRIBE_CHUNK_CONTEXT_WIRE_MAX_CHARS,
  TRANSCRIBE_CHUNK_LANGUAGE_PATTERN,
  TRANSCRIBE_CHUNK_MAX_BASE64_LENGTH,
  TRANSCRIBE_CHUNK_MIME_PATTERN,
  TRANSCRIBE_CHUNK_MODEL_KEY_PATTERN,
  TRANSCRIBE_CHUNK_MODELS_MAX,
  TRANSCRIBE_CHUNK_PREFERRED_PROVIDERS,
} from '../constants/transcribe-chunk.constants';

/**
 * ADR-221 — one Live Intelligence audio chunk, transcribed at the platform's
 * cost. The decoded-size ceiling (2 MiB) and the 30 s length cap are enforced
 * by the manager with their own codes; this bounds the wire.
 */
export const transcribeChunkSchema = z
  .object({
    contentBase64: z.string().min(1).max(TRANSCRIBE_CHUNK_MAX_BASE64_LENGTH),
    mimeType: z.string().min(1).max(127).regex(TRANSCRIBE_CHUNK_MIME_PATTERN),
    /**
     * BCP-47-ish hint (`en`, `ar`, `pt-BR`). Gemini reads it in the instruction as data; OpenAI gets
     * its ISO 639-1 form as `language`. A hint is never a promise: the speech decides.
     */
    languageHint: z.string().regex(TRANSCRIBE_CHUNK_LANGUAGE_PATTERN).optional(),
    /**
     * Background text for the recording (title, terms). Untrusted: the manager removes control and
     * format characters and angle brackets, and cuts it to 600 characters. Never logged.
     */
    context: z.string().max(TRANSCRIBE_CHUNK_CONTEXT_WIRE_MAX_CHARS).optional(),
    /**
     * Models to try first, in order, when each is an audio-capable row of the catalog. Unknown ones
     * are skipped; the normal walk follows. OpenAI's model is fixed by this service, so an OPENAI
     * entry chooses the provider only.
     */
    models: z
      .array(
        z
          .object({
            provider: z.enum(TRANSCRIBE_CHUNK_PREFERRED_PROVIDERS),
            model: z.string().regex(TRANSCRIBE_CHUNK_MODEL_KEY_PATTERN),
          })
          .strict(),
      )
      .max(TRANSCRIBE_CHUNK_MODELS_MAX)
      .optional(),
    /** Caller's idempotency/trace id (`live:<runId>:<chunkIndex>`). */
    requestId: z
      .string()
      .min(1)
      .max(200)
      .regex(/^[A-Za-z0-9:._-]+$/),
    /** Which product the platform pays for. Absent = Live Intelligence, as before. */
    payer: z.nativeEnum(TranscribeChunkPayer).optional(),
  })
  .strict();

export type TranscribeChunkDto = z.infer<typeof transcribeChunkSchema>;
