import { z } from 'zod';

import { VENDOR_TRY_SAMPLE_MAX_CHARS } from '../constants/vendor-try-samples.constants';

/** The optional sample text an admin types in the Try panel; it is vetted again for the row's kind before it is used. */
export const tryProviderSchema = z
  .object({ sample: z.string().max(VENDOR_TRY_SAMPLE_MAX_CHARS).optional() })
  .strict()
  .default({});

export type TryProviderDto = z.infer<typeof tryProviderSchema>;
