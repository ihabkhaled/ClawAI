import { z } from 'zod';

import { HIGHLIGHT_OBSERVATION_MAX_EVENTS } from '../../contracts/constants/highlight-schema.constants';
import { highlightObservationEventSchema } from '../../contracts/schemas/highlight-observation-event.schema';
import { highlightPausesSchema } from '../../contracts/schemas/highlight-pause.schema';
import { highlightWordStopsSchema } from '../../contracts/schemas/highlight-word-stop.schema';
import { HIGHLIGHT_STT_PIECES_PER_CHUNK } from '../constants/highlight-analysis.constants';

// The Json this package stores in unit inputs, unit results and signal buckets, read back with the
// same care as any stored Json.

const offset = z.number().int().min(0);

export const highlightSignalSecondSchema = z.object({
  second: offset,
  loudnessLufs: z.number().nullable(),
  motion: z.number().nullable(),
  cuts: offset,
  frozen: z.boolean(),
  black: z.boolean(),
  silent: z.boolean(),
  speech: z.number().nullable(),
});

export const highlightSignalBucketDataSchema = z.object({
  startSecond: offset,
  seconds: z.array(highlightSignalSecondSchema),
});

export const highlightStoredSheetSchema = z.object({
  relativePath: z.string().min(1).max(500),
  bytes: z.string().regex(/^\d{1,15}$/u),
  sha256: z.string().min(1).max(128),
  startMs: offset,
  endMs: offset,
});

/** The part of a SCAN (media) unit result OBSERVE reads: where each sweep sheet is and when. */
export const highlightScanSheetsSchema = z.object({
  sheets: z.array(highlightStoredSheetSchema),
});

export const highlightAudioChunkSchema = z.object({ seq: offset, startMs: offset, endMs: offset });

const highlightTranscribedPieceSchema = highlightAudioChunkSchema.extend({
  text: z.string().max(4_000),
  language: z.string().max(16).nullable(),
  isLyric: z.boolean(),
  // A unit result stored before pauses were measured has none.
  pauses: highlightPausesSchema.nullable().default(null),
  // Present only on a piece whose inner full stops were aligned.
  wordStops: highlightWordStopsSchema.optional(),
  cost: z.object({
    key: z.string().min(1).max(200),
    provider: z.string().max(64),
    model: z.string().max(200).nullable(),
    costMicroUsd: z
      .string()
      .regex(/^\d{1,15}$/u)
      .nullable(),
    seconds: offset,
    latencyMs: offset,
  }),
});

export const highlightTranscribeUnitResultSchema = z.union([
  z.object({
    pieces: z.array(highlightTranscribedPieceSchema).min(1).max(HIGHLIGHT_STT_PIECES_PER_CHUNK),
  }),
  // A unit result stored before pieces held one transcript for the whole chunk.
  highlightTranscribedPieceSchema.transform((piece) => ({ pieces: [piece] })),
]);

export const highlightAnalysisBlockSchema = z.object({ startSec: offset, endSec: offset });

export const highlightObserveUnitResultSchema = z.object({
  rows: z.array(
    z.object({
      unitKey: z.string().min(1).max(64),
      modelKey: z.string().min(1).max(300),
      startMs: offset,
      endMs: offset,
      summary: z.string().max(600),
      events: z.array(highlightObservationEventSchema).max(HIGHLIGHT_OBSERVATION_MAX_EVENTS),
    }),
  ),
  sheetsTotal: offset,
  sheetsViewed: offset,
  coveredMs: offset,
});
