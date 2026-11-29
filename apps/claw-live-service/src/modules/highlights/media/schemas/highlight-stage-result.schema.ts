import { z } from 'zod';

const bytesText = z.string().regex(/^\d{1,19}$/u);
const sha256 = z.string().regex(/^[\da-f]{64}$/u);
const relativePath = z.string().min(1).max(512);

/** What the ACQUIRE unit stores; `persist` reads it back to record the SOURCE asset. */
export const highlightAcquireResultSchema = z.object({
  relativePath,
  bytes: bytesText,
  sha256,
  durationMs: z.number().int().positive(),
  width: z.number().int().min(0).nullable(),
  height: z.number().int().min(0).nullable(),
  hasAudio: z.boolean(),
});

const signalSecondSchema = z.object({
  second: z.number().int().min(0),
  loudnessLufs: z.number().nullable(),
  motion: z.number().nullable(),
  cuts: z.number().int().min(0),
  frozen: z.boolean(),
  black: z.boolean(),
  silent: z.boolean(),
  speech: z.number().nullable(),
});

/**
 * What a SCAN unit stores. `sheets` is also how a later stage learns which source range each sweep
 * sheet covers.
 */
export const highlightScanUnitResultSchema = z.object({
  bucketIndex: z.number().int().min(0),
  startSecond: z.number().int().min(0),
  signals: z.array(signalSecondSchema).max(1000),
  sheets: z
    .array(
      z.object({
        index: z.number().int().min(0),
        startMs: z.number().int().min(0),
        endMs: z.number().int().min(0),
        relativePath,
        bytes: bytesText,
        sha256,
      }),
    )
    .max(200),
});

export const highlightScanUnitInputSchema = z.object({ bucket: z.number().int().min(0).max(1000) });
