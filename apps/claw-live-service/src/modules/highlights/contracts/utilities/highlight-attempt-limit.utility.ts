import {
  HIGHLIGHT_MAX_UNIT_ATTEMPTS,
  HIGHLIGHT_MAX_UNIT_OUTAGE_ATTEMPTS,
  HIGHLIGHT_OUTAGE_ERROR_CODES,
} from '../constants/highlight-engine.constants';

/** How many tries a unit gets when its latest failure carries this code (ADR-250). */
export function highlightUnitAttemptLimit(errorCode: string | null): number {
  return HIGHLIGHT_OUTAGE_ERROR_CODES.some((code) => code === errorCode)
    ? HIGHLIGHT_MAX_UNIT_OUTAGE_ATTEMPTS
    : HIGHLIGHT_MAX_UNIT_ATTEMPTS;
}
