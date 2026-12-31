import type {
  DeepResearchPriceLineKey,
  DeepResearchSettleCause,
  DeepResearchSettlement,
  DeepResearchSettleRequest,
} from '@claw/shared-types';

import type { ResearchJob } from '../../../generated/prisma';

/** What of a saved job decides its settlement. */
export type DeepJobSettleRow = Pick<
  ResearchJob,
  | 'status'
  | 'stopReason'
  | 'sourcesFound'
  | 'queriesUsed'
  | 'searchCalls'
  | 'reportMarkdown'
  | 'searchesAnswered'
  | 'failedQueries'
  | 'pricePolicyVersion'
>;

/** The part of a settlement only a newer price rule reads. */
export type DeepJobSettleFacts = Partial<
  Pick<DeepResearchSettleRequest, 'pricePolicyVersion' | 'cause' | 'lines' | 'cancelledAt'>
>;

/** `cause` is set only for a job that is charged under the rule with an accepted limit. */
export type DeepJobSettleDecision = {
  settlement: DeepResearchSettlement;
  cause: DeepResearchSettleCause | null;
};

/** The calls of one option of a job, added up from its charges. */
export type DeepJobOptionTotals = {
  key: DeepResearchPriceLineKey;
  /** What the settled calls cost, none above what was held for it. */
  costMicroUsd: number;
  tried: number;
  done: number;
};
