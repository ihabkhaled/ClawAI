import { z } from 'zod';

import { HIGHLIGHT_FORMAT_LINKS_FIELD } from '../constants/highlight-duration.constants';

/** The format links of a probe line. Untrusted: anything else reads as no links. */
export const highlightFormatLinksSchema = z.object({
  [HIGHLIGHT_FORMAT_LINKS_FIELD]: z.array(z.string()),
});

/** The part of Instagram's media link payload that is read. */
export const highlightInstagramHintSchema = z.object({
  duration_s: z.number().finite().positive(),
});
