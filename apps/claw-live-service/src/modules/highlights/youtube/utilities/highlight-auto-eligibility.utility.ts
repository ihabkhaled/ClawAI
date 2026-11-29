import { HighlightBoundaryQuality, HighlightVerificationStatus } from '@claw/shared-types';

import { highlightStoredExplanationSchema } from '../../contracts/schemas/highlight-clip-explanation.schema';
import { HIGHLIGHT_AUTO_BLOCKING_FLAGS } from '../constants/highlight-youtube-upload.constants';

/**
 * Whether a clip may be uploaded without a person looking at it first: its explanation reads, the
 * frame check passed, the cut is clean and no judge raised a blocking concern. Anything unknown
 * holds the clip back. Publishing it by hand is never affected.
 */
export function isHighlightAutoUploadable(explanation: unknown): boolean {
  const stored = highlightStoredExplanationSchema.safeParse(explanation);
  return (
    stored.success &&
    stored.data.verification === HighlightVerificationStatus.PASS &&
    stored.data.boundary === HighlightBoundaryQuality.SOFT &&
    !stored.data.flags.some((flag) => HIGHLIGHT_AUTO_BLOCKING_FLAGS.has(flag))
  );
}
