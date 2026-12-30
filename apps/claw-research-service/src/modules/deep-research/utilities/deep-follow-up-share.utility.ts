import type { DeepPlannerLimits, DeepResearchPlanDocument } from '../types/deep-planner.types';

type ShareLimits = Pick<
  DeepPlannerLimits,
  'gapMaxRounds' | 'gapQueriesPerRound' | 'followUpSharePercent'
>;

/**
 * The searches the job may use before its next follow-up round: its cap less what is held back for the rounds still
 * to run, so a first pass that fills the cap still leaves room to search what stayed weak (plan 6.6). Nothing is
 * held back for a job with no sub-questions (nothing to follow up) or with follow-up rounds off. The job's cap
 * itself does not change.
 */
export function queriesBeforeFollowUp(
  maxQueries: number,
  plan: Pick<DeepResearchPlanDocument, 'subQuestions' | 'gapRounds'> | null,
  limits: ShareLimits,
): number {
  const roundsLeft = plan === null ? 0 : Math.max(0, limits.gapMaxRounds - plan.gapRounds);
  if (plan === null || plan.subQuestions.length === 0 || roundsLeft === 0) {
    return maxQueries;
  }
  const share = Math.floor((maxQueries * limits.followUpSharePercent) / 100);
  return maxQueries - Math.min(share, roundsLeft * limits.gapQueriesPerRound);
}
