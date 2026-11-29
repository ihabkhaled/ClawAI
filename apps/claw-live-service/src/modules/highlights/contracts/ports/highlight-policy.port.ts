import type { HighlightPlanPolicy, HighlightPolicyConfig } from '@claw/shared-types';

import type { ActiveHighlightPolicy } from '../types/highlight-policy.types';

/**
 * The versioned policy. A job pins the version it was created under; the kill switch and retention
 * read the active one. A missing or invalid policy refuses work (fail closed). Provided by policy
 * under HIGHLIGHT_POLICY_PORT.
 */
export type HighlightPolicyPort = {
  active(): Promise<ActiveHighlightPolicy>;
  byVersion(version: number): Promise<ActiveHighlightPolicy>;
  /** The plan's row, or the (disabled) defaultPlan when the slug has none. */
  planPolicy(config: HighlightPolicyConfig, planSlug: string | null): HighlightPlanPolicy;
  /** Drops the cache so the next read sees a just-written version. */
  invalidate(): void;
};
