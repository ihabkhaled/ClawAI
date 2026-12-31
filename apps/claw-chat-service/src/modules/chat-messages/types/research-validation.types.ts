import type { InputJsonValue } from '../../../common/types/database-json.types';
/** `bundle.validation` as chat stores it with the run: JSON passed through, read only by `researchClaimsOf`. */
export type ResearchBundleValidation = { claims: InputJsonValue[] };

/** One assessed claim of a research run (ADR-243), as far as chat reads it. */
export type ResearchClaimView = {
  id: string;
  text: string;
  status: string;
  explanation: string;
  /** Evidence item ids that report the same figure, and ids that report another. */
  supportingIds: string[];
  contradictingIds: string[];
};
