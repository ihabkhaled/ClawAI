import { or } from '@prisma/orm-postgres/orm-client';
import { DeepResearchPriceLineKey } from '@claw/shared-types';

import type { ResearchJobChargeCondition } from '../types/deep-job-condition.types';

/** The calls the report writer asked for: from the report's money, or the second review's own line. */
export const DEEP_REPORT_CALLS: ResearchJobChargeCondition = (charge) =>
  or(charge.fromReserve.eq(true), charge.lineKey.eq(DeepResearchPriceLineKey.SECOND_REVIEW));
