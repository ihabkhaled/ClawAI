import { z } from 'zod';

const offset = z.number().min(0);

/** What the aligner process is sent. */
export const highlightAlignRequestSchema = z.object({
  id: z.number().int().min(0),
  samples: z.instanceof(Float32Array),
  tokens: z.array(z.string()),
});

/** What it answers. `failed` means the model could not run, not that the words did not fit. */
export const highlightAlignReplySchema = z.object({
  id: z.number().int().min(0),
  failed: z.boolean(),
  words: z.array(z.object({ startMs: offset, endMs: offset }).nullable()).nullable(),
});
