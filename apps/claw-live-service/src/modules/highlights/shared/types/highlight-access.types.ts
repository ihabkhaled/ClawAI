import type { FeatureAccessDecision, HighlightPlanPolicy } from '@claw/shared-types';

import type { ActiveHighlightPolicy } from '../../contracts/types/highlight-policy.types';

/** The caller, their plan under the active policy, and the feature-access decision. */
export type HighlightCallerAccess = {
  policy: ActiveHighlightPolicy;
  planSlug: string | null;
  /** The plan's limits and price row (the disabled default row for a slug with none). */
  plan: HighlightPlanPolicy;
  isAdmin: boolean;
  decision: FeatureAccessDecision;
};
