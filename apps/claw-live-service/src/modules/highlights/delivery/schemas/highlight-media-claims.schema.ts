import { HighlightMediaDisposition } from '@claw/shared-types';
import { z } from 'zod';

import { HIGHLIGHT_PATH_ID_PATTERN } from '../../contracts/constants/highlight-storage.constants';

/** The signed content of a media token: one user, one clip, one file, one use of it, one expiry. */
export const highlightMediaClaimsSchema = z.strictObject({
  u: z.string().min(1).max(128),
  c: z.string().regex(HIGHLIGHT_PATH_ID_PATTERN),
  a: z.string().regex(HIGHLIGHT_PATH_ID_PATTERN),
  d: z.enum(HighlightMediaDisposition),
  e: z.number().int().positive(),
});
