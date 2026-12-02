/**
 * One plan's Highlight Studio limits, read from the ACTIVE policy (ADR-256). Limits only: no price,
 * no model chain, no secret.
 */
export type HighlightPlanLimitsView = {
  slug: string;
  /** Always true in the list: a disabled plan is left out. Kept so a client can state it. */
  enabled: boolean;
  /** Null means no monthly limit. */
  jobsPerMonth: number | null;
  jobsPerDay: number;
  maxSourceSeconds: number;
  maxClips: number;
  maxOutputHeight: number;
  concurrentJobs: number;
};

/**
 * `GET /highlights/plans` (public, cached 30 s). Order: free, starter, plus, pro, team, scale, then
 * any other enabled plan by name. `admin` and `unlimited` are never listed. When the policy cannot
 * be read the route answers 503 with no numbers.
 */
export type HighlightPlanLimitsResponse = {
  policyVersion: number;
  plans: HighlightPlanLimitsView[];
};
