import { z } from 'zod';

import { RUNTIME_V2_TOTALS_MIN_STEPS } from '../constants/runtime-v2-run-totals.constants';

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

/** One stored step: `[input, output, cached]`. */
export const runtimeV2StepRecordSchema = z.tuple([count, count, count]);

/**
 * What lands on the answer at `metadata.runtimeV2.runTotals`: counts only, and
 * exactly these keys. No provider, model, rate or cost (rule 37 item 22).
 */
export const runtimeV2RunTotalsMetadataSchema = z
  .object({
    steps: count.min(RUNTIME_V2_TOTALS_MIN_STEPS),
    inputTokens: count,
    outputTokens: count,
    cachedInputTokens: count.optional(),
  })
  .strict();
