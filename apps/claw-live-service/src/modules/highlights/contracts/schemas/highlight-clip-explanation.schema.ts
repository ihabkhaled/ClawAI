import {
  HighlightAgreement,
  HighlightBoundaryQuality,
  HighlightModerationFlag,
  HighlightVerificationStatus,
} from '@claw/shared-types';
import { z } from 'zod';

import {
  HIGHLIGHT_EXPLANATION_MAX_EVIDENCE,
  HIGHLIGHT_EXPLANATION_MAX_JURORS,
  HIGHLIGHT_EXPLANATION_NOTE_MAX_CHARS,
  HIGHLIGHT_EXPLANATION_REASON_MAX_CHARS,
} from '../constants/highlight-schema.constants';
import { highlightPlainText } from './highlight-plain-text.schema';

const jurorCountSchema = z.number().int().min(0).max(HIGHLIGHT_EXPLANATION_MAX_JURORS);

/**
 * `highlight_clips.explanation`: HighlightClipExplanation without the votes (those come from
 * `highlight_votes`). It is model output: every text is length-checked before it is scanned, and a
 * value that does not fit reads as no explanation. SELECT writes it, the clip view shows it, and
 * publishing reads it to decide whether a clip may upload by itself.
 */
export const highlightStoredExplanationSchema = z.object({
  reason: highlightPlainText(HIGHLIGHT_EXPLANATION_REASON_MAX_CHARS),
  evidence: z
    .array(
      z.object({
        atMs: z.number().int().min(0),
        note: highlightPlainText(HIGHLIGHT_EXPLANATION_NOTE_MAX_CHARS).nullable(),
      }),
    )
    .max(HIGHLIGHT_EXPLANATION_MAX_EVIDENCE),
  proposedBy: jurorCountSchema,
  jurorCount: jurorCountSchema,
  agreement: z.enum(HighlightAgreement).nullable(),
  boundary: z.enum(HighlightBoundaryQuality).nullable(),
  verification: z.enum(HighlightVerificationStatus).nullable(),
  flags: z
    .array(z.enum(HighlightModerationFlag))
    .max(Object.values(HighlightModerationFlag).length),
});
