import {
  HighlightErrorCode,
  type HighlightModelAdmissionView,
  type HighlightModelRef,
  type HighlightPolicyConfig,
} from '@claw/shared-types';

import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';

function pickKey(pick: HighlightModelRef): string {
  return JSON.stringify([pick.provider, pick.model]);
}

/**
 * The most picks a plan may choose. ClawAI pays a Free job's picks, so Free takes the smallest count
 * a job can run with (lead decision: "the user's 3 picks").
 */
export function highlightMaxPicks(config: HighlightPolicyConfig, planSlug: string | null): number {
  return isHighlightPlatformPaidPlan(planSlug) ? config.minPickedModels : config.maxPickedModels;
}

/** The count and the distinctness of the picks, before anything is asked about them. */
export function highlightPicksShapeError(
  picks: readonly HighlightModelRef[],
  config: HighlightPolicyConfig,
  planSlug: string | null,
): HighlightErrorCode | null {
  const distinct = new Set(picks.map(pickKey)).size === picks.length;
  const counted =
    picks.length >= config.minPickedModels && picks.length <= highlightMaxPicks(config, planSlug);
  return distinct && counted ? null : HighlightErrorCode.HIGHLIGHT_MODELS_INVALID;
}

/**
 * The admission answers in the order of the picks. Null when the gateway left a pick unanswered: a
 * pick nobody checked is never admitted.
 */
export function alignHighlightAdmissions(
  picks: readonly HighlightModelRef[],
  admissions: readonly HighlightModelAdmissionView[],
): HighlightModelAdmissionView[] | null {
  const answers = new Map(admissions.map((admission) => [pickKey(admission), admission]));
  const aligned = picks.flatMap((pick) => {
    const answer = answers.get(pickKey(pick));
    return answer === undefined ? [] : [answer];
  });
  return aligned.length === picks.length ? aligned : null;
}

/** Why the admitted picks may not start a job: a refused pick, or too few that can see. */
export function highlightAdmissionError(
  admissions: readonly HighlightModelAdmissionView[],
  config: HighlightPolicyConfig,
): HighlightErrorCode | null {
  const refused = admissions.find((admission) => admission.refusal !== null);
  if (refused !== undefined) return refused.refusal;
  const seeing = admissions.filter((admission) => admission.supportsVision).length;
  return seeing >= config.minVisionModels ? null : HighlightErrorCode.HIGHLIGHT_MODEL_NOT_VISION;
}
