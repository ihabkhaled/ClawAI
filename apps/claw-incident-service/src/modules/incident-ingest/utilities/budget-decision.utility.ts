import { IncidentBudgetOutcome } from '../../incidents/enums/incident-decision.enum';
import type { IncidentBudgetDecision } from '../../incidents/types/incident-decision.types';

/**
 * True only for a reply that has the shape of a decision. A budget that answers with anything else, such as an empty
 * reply or an outcome nobody defined, is not an allow: the caller refuses (ADV-051).
 */
export function isBudgetDecision(value: unknown): value is IncidentBudgetDecision {
  if (typeof value !== 'object' || value === null || !('outcome' in value)) return false;
  if (value.outcome === IncidentBudgetOutcome.ALLOWED) return true;
  const isRefusal =
    value.outcome === IncidentBudgetOutcome.EXCEEDED ||
    value.outcome === IncidentBudgetOutcome.UNAVAILABLE;
  return (
    isRefusal &&
    'retryAfterSeconds' in value &&
    typeof value.retryAfterSeconds === 'number' &&
    'scope' in value
  );
}
