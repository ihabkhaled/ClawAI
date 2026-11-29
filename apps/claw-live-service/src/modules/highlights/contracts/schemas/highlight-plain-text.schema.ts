import { z } from 'zod';

import { carriesLinkOrMarkup } from '../../../../common/utilities/plain-text.utility';

/**
 * A string from a model or the web: bounded, with no link and no markup. The one builder of every
 * Highlight contract schema, so the rule cannot drift between them.
 *
 * Length first, scan second. Zod runs a refinement even after `.max()` failed, and the markup scan
 * is quadratic on a hostile pump (`<a<a<a...` with no `>`, `[[[[`, `![![`): measured at about 0.5 s
 * for 64 000 characters and about 1 s for 64 000 `[`, so a megabyte would block the event loop for
 * minutes. A value past `maxChars` is already rejected by `.max()`, so it is never scanned, and the
 * scan itself only ever sees at most `maxChars` characters.
 */
export function highlightPlainText(maxChars: number, minChars = 0): z.ZodString {
  return z
    .string()
    .min(minChars)
    .max(maxChars)
    .refine(
      (text) => text.length > maxChars || !carriesLinkOrMarkup(text),
      'a link or markup is not allowed',
    );
}
