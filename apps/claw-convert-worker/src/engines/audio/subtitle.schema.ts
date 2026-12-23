import { z } from 'zod';

const segment = z.object({ start: z.number(), end: z.number(), text: z.string() });

/** The segment list transcription providers return, alone or under `segments`. */
export const segmentsSchema = z.union([
  z.array(segment),
  z.object({ segments: z.array(segment) }).transform((value) => value.segments),
]);
