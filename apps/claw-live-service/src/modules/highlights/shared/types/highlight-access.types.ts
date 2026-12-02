import type { FeatureAccessDecision, HighlightPlanPolicy } from '@claw/shared-types';

import type { ActiveHighlightPolicy } from '../../contracts/types/highlight-policy.types';
import type { HighlightTokenQuota } from '../../contracts/types/highlight-token.types';

/** The caller, their plan under the active policy, and the feature-access decision. */
export type HighlightCallerAccess = {
  policy: ActiveHighlightPolicy;
  planSlug: string | null;
  /** The plan's limits and price row (the disabled default row for a slug with none). */
  plan: HighlightPlanPolicy;
  isAdmin: boolean;
  decision: FeatureAccessDecision;
  /** The user's token windows as auth answered; null when the answer carried none (ADR-257). */
  tokenQuota: HighlightTokenQuota | null;
};
