import { DeepResearchPriceLineKey } from '@claw/shared-types';

/** The calls the report writer asked for: from the report's money, or the second review's own line. */
export const DEEP_REPORT_CALLS = {
  OR: [{ fromReserve: true }, { lineKey: DeepResearchPriceLineKey.SECOND_REVIEW }],
};
