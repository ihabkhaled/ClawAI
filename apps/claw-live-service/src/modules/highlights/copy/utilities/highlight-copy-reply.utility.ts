// The lead pick's reply turned into clip text, and the schema that asks once more when it cannot be
// used: no title left after cleaning, or text in another language than the user asked for.

import type { Locale } from '@claw/shared-types';
import type { z } from 'zod';

import { isInLanguage } from '../../../../common/utilities/language.utility';
import { highlightCopyEnvelopeSchema } from '../schemas/highlight-copy.schema';
import type { HighlightClipCopy, HighlightCopyEnvelope } from '../types/highlight-copy.types';
import {
  buildHighlightTags,
  sanitizeHighlightDescription,
  sanitizeHighlightTitle,
} from './highlight-copy-text.utility';

export function toHighlightClipCopy(reply: HighlightCopyEnvelope): HighlightClipCopy {
  return {
    title: sanitizeHighlightTitle(reply.title),
    description: sanitizeHighlightDescription(reply.description),
    tags: buildHighlightTags(reply.tags),
  };
}

export function highlightCopyReplySchema(language: Locale): z.ZodType<HighlightCopyEnvelope> {
  return highlightCopyEnvelopeSchema.superRefine((reply, check) => {
    const copy = toHighlightClipCopy(reply);
    if (copy.title === '') {
      check.addIssue({ code: 'custom', message: 'the title is empty' });
    } else if (!isInLanguage(`${copy.title}\n${copy.description}`, language)) {
      check.addIssue({ code: 'custom', message: 'the text is not in the asked language' });
    }
  });
}
