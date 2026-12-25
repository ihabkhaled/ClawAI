import { type PlanPriceVersion } from '../../../generated/prisma';

/** A bought term of one plan. `version` is null for a term recorded without one. */
export type PaidPlanTerm = { startsAt: Date; version: PlanPriceVersion | null };
