import type { DeepResearchOptionCap } from '@claw/shared-types';

import type { DeepJobQuerySpec } from './deep-discovery.types';

/** An option as kept on the job: the most it may spend and, as shown at the start, how many units it plans. */
export type DeepJobOptionTerms = DeepResearchOptionCap & { plannedUnits?: number };

/** The searches of one unit an option sells: one more language, or one more round of searches. */
export type DeepJobOptionUnit = {
  /** Not sent yet. A query leaves the list once it was tried, whatever came of it. */
  queries: Array<Pick<DeepJobQuerySpec, 'query' | 'language'>>;
  /** Searches of this unit at least one engine answered, and those none did. */
  answered: number;
  failed: number;
};

/** What one added option has done so far (`planState.optionWork`, by price line). */
export type DeepJobOptionWork = {
  /** Units still to search; the first one may be under way. */
  units: DeepJobOptionUnit[];
  /** Units ever scheduled. */
  started: number;
  /** Units a provider answered ("found nothing" is an answer), and units where every search failed. */
  done: number;
  failed: number;
  /** Nothing more is searched for this option: all done, its money is used, or there is nothing to search. */
  ended: boolean;
  /** The languages an option added, for an honest list in the report. */
  languages: string[];
};

/** What the language step may ask a model for. */
export type DeepOptionLanguageAsk = {
  /** Languages the job searches anyway. */
  covered: readonly string[];
  /** Languages the owner named that the job's own plan left out: they come first. */
  wanted: readonly string[];
  languages: number;
  queriesPerLanguage: number;
};
