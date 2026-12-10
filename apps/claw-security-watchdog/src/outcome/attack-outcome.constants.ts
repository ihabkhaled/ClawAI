/**
 * What the server answered to a hostile request (ADR-278). Derived from the access-log line today; the
 * value is stored on the event as `rawEvidence.outcome`.
 */
export const ATTACK_OUTCOMES = [
  'refused-at-edge',
  'rate-limited',
  'refused',
  'not-found',
  'redirected',
  'served',
  'server-error',
  'unknown',
] as const;
export type AttackOutcome = (typeof ATTACK_OUTCOMES)[number];

/** No content came back. `unknown` is deliberately not here: it is never read as safe. */
export const NO_CONTENT_OUTCOMES: readonly AttackOutcome[] = [
  'refused-at-edge',
  'rate-limited',
  'refused',
  'not-found',
  'redirected',
];

/**
 * The part of the outcome an alert is keyed on, so a served request never folds into the alert of a
 * refused one.
 */
export type OutcomeClass = 'no-content' | 'served' | 'server-error' | 'unknown';

export const OUTCOME_LABELS: Readonly<Record<AttackOutcome, string>> = {
  'refused-at-edge': 'Refused at the edge',
  'rate-limited': 'Rate-limited',
  refused: 'Refused',
  'not-found': 'Not found',
  redirected: 'Redirected',
  served: 'Served',
  'server-error': 'Server error',
  unknown: 'Unknown',
};

export const OUTCOME_MEANINGS: Readonly<Record<AttackOutcome, string>> = {
  'refused-at-edge':
    'nginx refused it by policy. No service saw the request and nothing was returned.',
  'rate-limited': 'The request budget refused it. Nothing was returned.',
  refused: 'nginx or the application said no. Nothing was returned.',
  'not-found': 'It reached routing and there was nothing there.',
  redirected: 'It was sent somewhere else. The follow-up request, if any, is logged on its own.',
  served: 'Content was returned. Check what it was.',
  'server-error': 'The request made something fail. A person should look at it.',
  unknown: 'The status could not be read. Treat it as needing review, not as safe.',
};

export function isAttackOutcome(value: unknown): value is AttackOutcome {
  return ATTACK_OUTCOMES.some((outcome) => outcome === value);
}

export function outcomeClassOf(outcome: AttackOutcome): OutcomeClass {
  if (outcome === 'served' || outcome === 'server-error' || outcome === 'unknown') return outcome;
  return 'no-content';
}
