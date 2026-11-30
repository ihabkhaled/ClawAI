import type { ReservedFeature } from '@claw/shared-entitlements';

/** The research features whose plan allowance is enforced: held before the work, settled after it. */
export type ReservedResearchFeature = Extract<ReservedFeature, 'WEB_SEARCH' | 'WEB_FETCH'>;

export type ResearchAllowanceRefusal = {
  reason: string;
  used: number;
  limit: number;
  window: string | null;
};
