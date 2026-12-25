import type { PaygHold, ReservedFeature } from '@claw/shared-entitlements';

/** The research features whose plan allowance is enforced: held before the work, settled after it. */
export type ReservedResearchFeature = Extract<
  ReservedFeature,
  'WEB_SEARCH' | 'WEB_FETCH' | 'WEB_EXTRACT'
>;

/** The answer to "may this page be extracted?": the held unit, or why not, in words for the run's warnings. */
export type ExtractionHold =
  { allowed: true; reservationId: string | null } | { allowed: false; reason: string };

export type ResearchAllowanceRefusal = {
  reason: string;
  used: number;
  limit: number;
  window: string | null;
};

/** The vendor row one search goes to: what it costs is the row's price, else its kind's price. */
export type ResearchCallPrice = { kind: string; costMicroUsdPerCall?: number | null };

/** Money held for one search or page read, until it is known whether the call delivered. */
export type ResearchCallHold = { userId: string; hold: PaygHold; priceMicroUsd: number };
