import {
  type HighlightFailureReasonView,
  HighlightFailureSide,
  highlightFailureSideOf,
} from '@claw/shared-types';

import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { TranslateFunction } from '@/types';
import { highlightEnumKey, highlightErrorMessageKey } from '@/utilities/highlight-format.utility';

/** The sentence that says whose side a failure is on (the side table is `highlightFailureSideOf`, shared with the server). */
export function highlightFailureSideNoteKey(side: HighlightFailureSide): string {
  return side === HighlightFailureSide.USER
    ? 'highlights.job.failureSideUser'
    : 'highlights.job.failureSideSystem';
}

/** The side of a job's headline code; a job with no code is ours (the server never leaves a failure unnamed). */
export function highlightFailureSideOfCode(code: string | null | undefined): HighlightFailureSide {
  return highlightFailureSideOf(code ?? '');
}

/** The admin badge text of one side. */
export function highlightAdminSideKey(side: HighlightFailureSide): string {
  return side === HighlightFailureSide.USER
    ? 'highlights.admin.failureSideUser'
    : 'highlights.admin.failureSideSystem';
}

/** One line a user reads for a failed stage: the stage, the plain reason and how often it happened. No provider, no model. */
export function highlightFailureReasonLine(
  reason: Pick<HighlightFailureReasonView, 'stage' | 'code' | 'count'>,
  t: TranslateFunction,
): string {
  return t('highlights.job.failureReasonLine', {
    stage: t(highlightEnumKey(HighlightEnumSection.STAGES, reason.stage)),
    reason: t(highlightErrorMessageKey(reason.code)),
    count: reason.count,
  });
}
