import type { DeepResearchPriceLineKey } from '@claw/shared-types';

import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';

/** The options whose work is searches this service runs. Another option's money stays untouched and returns. */
export type DeepSearchOptionKey =
  DeepResearchPriceLineKey.EXTRA_LANGUAGES | DeepResearchPriceLineKey.EXHAUSTIVE_SEARCH;

/**
 * The exhaustive search adds to a job that finished its own searching. It never runs when the providers are gone,
 * the time or the pages are used up, or somebody stopped the job.
 */
export const DEEP_EXHAUSTIVE_AFTER: ReadonlySet<DeepJobStopReason> = new Set([
  DeepJobStopReason.COST_CAP,
  DeepJobStopReason.QUERY_CAP,
  DeepJobStopReason.SATURATED,
  DeepJobStopReason.NO_NEW_QUERIES,
]);
