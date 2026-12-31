import type { DeepResearchScopeChoice } from '../types/deep-research.types';

/** Only the language and date fields of a validated send; empty when everything is automatic. */
export function deepResearchScopeOf(send: DeepResearchScopeChoice): DeepResearchScopeChoice {
  const { languageScope, researchLanguages, dateScope, dateFrom, dateTo } = send;
  return {
    ...(languageScope === undefined ? {} : { languageScope }),
    ...(researchLanguages === undefined ? {} : { researchLanguages }),
    ...(dateScope === undefined ? {} : { dateScope }),
    ...(dateFrom === undefined ? {} : { dateFrom }),
    ...(dateTo === undefined ? {} : { dateTo }),
  };
}
