import {
  HighlightMediaDisposition,
  HighlightMediaKind,
  HighlightRenditionAspect,
} from '@claw/shared-types';
import { z } from 'zod';

import { HIGHLIGHT_PATH_ID_PATTERN } from '../../contracts/constants/highlight-storage.constants';
import { HIGHLIGHT_MEDIA_TOKEN_MAX_CHARS } from '../constants/highlight-delivery.constants';

export const highlightMediaClipIdSchema = z.string().regex(HIGHLIGHT_PATH_ID_PATTERN);

/** Shape only: the signature check decides whether it is a token. */
export const highlightMediaTokenParamSchema = z
  .string()
  .min(1)
  .max(HIGHLIGHT_MEDIA_TOKEN_MAX_CHARS);

export const highlightMediaTokenBodySchema = z.strictObject({
  kind: z.enum(HighlightMediaKind),
  aspect: z.enum(HighlightRenditionAspect),
  disposition: z.enum(HighlightMediaDisposition),
});
