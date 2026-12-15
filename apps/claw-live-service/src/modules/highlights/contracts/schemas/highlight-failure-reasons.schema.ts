import {
  type HighlightAdminFailureReasonView,
  HighlightErrorCode,
  type HighlightFailureReasonView,
  HighlightFailureSide,
  HighlightStage,
} from '@claw/shared-types';
import { z } from 'zod';

import {
  HIGHLIGHT_FAILURE_REASON_NAME_MAX_CHARS,
  HIGHLIGHT_FAILURE_REASONS_MAX,
} from '../constants/highlight-failure-reasons.constants';

/**
 * One stored reason (`highlight_jobs.failure_reasons`, ADR-305): codes and counts, the pick's own provider and
 * model name. Never provider text, a prompt or a key. Read with `safeParse`: a bad value means "none".
 */
export const highlightFailureReasonSchema = z.object({
  stage: z.nativeEnum(HighlightStage),
  code: z.nativeEnum(HighlightErrorCode),
  side: z.nativeEnum(HighlightFailureSide),
  provider: z.string().max(HIGHLIGHT_FAILURE_REASON_NAME_MAX_CHARS).nullable(),
  model: z.string().max(HIGHLIGHT_FAILURE_REASON_NAME_MAX_CHARS).nullable(),
  count: z.number().int().min(1),
});

export const highlightFailureReasonsSchema = z
  .array(highlightFailureReasonSchema)
  .max(HIGHLIGHT_FAILURE_REASONS_MAX);

export type HighlightStoredFailureReason = z.infer<typeof highlightFailureReasonSchema>;

/** The stored list, or `[]` for a null, old or invalid value. */
export function parseHighlightFailureReasons(stored: unknown): HighlightStoredFailureReason[] {
  const parsed = highlightFailureReasonsSchema.safeParse(stored);
  return parsed.success ? parsed.data : [];
}

/** What the job's owner gets: plain codes, no provider or model. Equal codes of two picks are summed. */
export function toHighlightOwnerFailureReasons(
  reasons: readonly HighlightStoredFailureReason[],
): HighlightFailureReasonView[] {
  const byKey = new Map<string, HighlightFailureReasonView>();
  for (const reason of reasons) {
    const key = `${reason.stage}|${reason.code}|${reason.side}`;
    const known = byKey.get(key);
    if (known === undefined) {
      byKey.set(key, {
        stage: reason.stage,
        code: reason.code,
        side: reason.side,
        count: reason.count,
      });
    } else {
      known.count += reason.count;
    }
  }
  return [...byKey.values()];
}

/** What an administrator gets: the same with the pick's provider and model. */
export function toHighlightAdminFailureReasons(
  reasons: readonly HighlightStoredFailureReason[],
): HighlightAdminFailureReasonView[] {
  return reasons.map((reason) => ({ ...reason }));
}
