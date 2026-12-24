import { TOOL_TIMEOUT_MAX_MS } from '../../catalog/constants/catalog.constants';
import { CONSENT_REQUEST_TTL_MS } from '../../consent-requests/constants/consent-requests.constants';
import { HARD_TIMEOUT_GRACE_MS } from '../../runtime/constants/runtime.constants';
import {
  RUN_LEDGER_MS_PER_MINUTE,
  RUN_LEDGER_MS_PER_SECOND,
} from '../constants/run-ledger.constants';

/**
 * The least `runLedger.retentionMinutes` that is safe, in whole minutes, derived from the limits that already exist
 * (nothing new is tuned here). A claim must still be there when:
 *  - a crashed call is finally recognised as unknown, which takes up to the largest `runLedger.staleClaimSeconds`;
 *  - a sibling lane that sat on a consent card for its whole lifetime (CONSENT_REQUEST_TTL_MS) comes back; and
 *  - the longest tool call, its own deadline plus the hard-timeout grace, has ended.
 * The three are added (more than any real run needs) and the result is rounded up to the next whole minute, so the
 * retention is always above the longest card pause plus run. A claim that expired earlier would let the same request
 * make the same change twice.
 */
export function retentionFloorMinutes(staleSecondsMax: number): number {
  const milliseconds =
    staleSecondsMax * RUN_LEDGER_MS_PER_SECOND +
    CONSENT_REQUEST_TTL_MS +
    TOOL_TIMEOUT_MAX_MS +
    HARD_TIMEOUT_GRACE_MS;
  return Math.floor(milliseconds / RUN_LEDGER_MS_PER_MINUTE) + 1;
}
