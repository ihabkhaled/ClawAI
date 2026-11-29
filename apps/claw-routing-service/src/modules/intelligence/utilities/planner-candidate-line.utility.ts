import type { PlannerCandidate } from '../types/ai-route-plan.types';

/** `label=value` for a set, non-empty text value. */
function textField(label: string, value: string | null | undefined): string | null {
  return value ? `${label}=${value}` : null;
}

/** `label=true|false` when the flag is known. */
function flagField(label: string, value: boolean | null | undefined): string | null {
  return value === null || value === undefined ? null : `${label}=${String(value)}`;
}

/** `label=n` when the number is known. */
function numberField(label: string, value: number | null | undefined): string | null {
  return value === null || value === undefined ? null : `${label}=${String(value)}`;
}

/** `label=[a,b,c,d]`, at most four entries, when there are any. */
function listField(label: string, values: readonly string[] | undefined): string | null {
  return values !== undefined && values.length > 0
    ? `${label}=[${values.slice(0, 4).join(',')}]`
    : null;
}

/**
 * One candidate as the planner prompt lists it:
 * `- PROVIDER/model | tier=A | cost=STANDARD | … | inflight=2`. Unknown fields are
 * left out rather than printed as null.
 */
export function formatPlannerCandidateLine(candidate: PlannerCandidate): string {
  const fields = [
    `${candidate.provider}/${candidate.model}`,
    textField('tier', candidate.qualityTier),
    textField('cost', candidate.costClass),
    textField('latency', candidate.latencyClass),
    textField('privacy', candidate.privacyClass),
    flagField('tools', candidate.supportsTools),
    flagField('vision', candidate.supportsVision),
    flagField('longCtx', candidate.supportsLongContext),
    listField('strong', candidate.domainStrengths),
    listField('weak', candidate.weakDomains),
    candidate.requiresCredit === undefined
      ? null
      : `credit=${candidate.requiresCredit ? 'yes' : 'no'}`,
    // Real dollars beat a cost CLASS: "PREMIUM" cannot be compared against
    // another "PREMIUM", but 3.00 against 15.00 can.
    numberField('in$/1M', candidate.inputCostPer1M),
    numberField('out$/1M', candidate.outputCostPer1M),
    numberField('ctx', candidate.contextWindowTokens),
    candidate.inFlightCount === undefined ? null : `inflight=${String(candidate.inFlightCount)}`,
  ];
  return `- ${fields.filter((field) => field !== null).join(' | ')}`;
}
