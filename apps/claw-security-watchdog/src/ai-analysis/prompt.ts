import type { WatchdogEvent } from '../shared/event-bus';
import type { RoleExecutionResult, WatchdogAnalysisRole } from './types';

const ROLE_INSTRUCTIONS: Record<WatchdogAnalysisRole, string> = {
  triage:
    'You are the TRIAGE analyst. Decide quickly whether this signal deserves deeper analysis at all.',
  'deep-analysis':
    'You are the DEEP-ANALYSIS analyst. Investigate the evidence thoroughly and explain the mechanism of the suspected threat, if any.',
  'false-positive-check':
    'You are the FALSE-POSITIVE-CHECK analyst, the final gate before a human is alerted. Actively look for a benign explanation the earlier roles may have missed before confirming any verdict.',
  'impact-assessment':
    'You are the IMPACT-ASSESSMENT analyst. Estimate what damage this could cause if it is real and goes unaddressed.',
  'remediation-advice':
    'You are the REMEDIATION-ADVICE analyst. Recommend what should happen next, strictly from the allowed action vocabulary.',
};

const RESPONSE_CONTRACT =
  'Respond with EXACTLY one JSON object and nothing else, matching this shape: { "isLikelyRealThreat": boolean, "confidence": number (0 to 1), "explanation": string, "recommendedAction": "none" | "alert" | "auto-act" }';

/** JSON-safe projection of a `WatchdogEvent` for prompt text (dates as ISO strings). */
function serializeEventForPrompt(event: WatchdogEvent): string {
  return JSON.stringify({
    id: event.id,
    domain: event.domain,
    severity: event.severity,
    source: event.source,
    detectedAt: event.detectedAt,
    summary: event.summary,
    rawEvidence: event.rawEvidence,
  });
}

function summarizePriorResult(result: RoleExecutionResult): string {
  if (result.verdict === null) {
    return `${result.role}: FAILED (every configured model for this role failed)`;
  }
  const verdict = result.verdict;
  return `${result.role}: isLikelyRealThreat=${String(verdict.isLikelyRealThreat)} confidence=${verdict.confidence} -> ${verdict.explanation}`;
}

/**
 * Builds the role-specific prompt text handed to a {@link ModelCaller} via `ModelCallRequest.prompt`.
 * Pure and synchronous, so it is trivial to unit test or snapshot, and carries no model-specific
 * formatting — that belongs entirely to whichever adapter implements `ModelCaller` for a given
 * provider.
 */
export function buildAnalysisPrompt(
  role: WatchdogAnalysisRole,
  event: WatchdogEvent,
  priorRoleResults: readonly RoleExecutionResult[],
): string {
  const sections: string[] = [
    // `role` is the closed `WatchdogAnalysisRole` union, never an arbitrary request-derived string.
    // eslint-disable-next-line security/detect-object-injection
    ROLE_INSTRUCTIONS[role],
    RESPONSE_CONTRACT,
    `EVENT: ${serializeEventForPrompt(event)}`,
  ];

  if (priorRoleResults.length > 0) {
    const priorSummaries = priorRoleResults.map(summarizePriorResult);
    sections.push(`PRIOR ROLE FINDINGS:\n${priorSummaries.join('\n')}`);
  }

  return sections.join('\n\n');
}
