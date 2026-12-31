import type { Condition, ModelAccessor } from '@prisma/orm-postgres/orm-client';

import type { Contract } from '../../../generated/prisma';

/** A boolean expression, as `and`, `or`, `not` and `where` all take it. */
export type DbCondition = Extract<Condition<Contract>, { returnType: unknown }>;

/** The fields of a research job inside a `where` or `orderBy` callback. */
export type ResearchJobFields = ModelAccessor<Contract, 'ResearchJob', 'public'>;

/** A reusable filter on research jobs: pass it to `.where(...)`, or call it inside another condition. */
export type ResearchJobCondition = (job: ResearchJobFields) => DbCondition;

/** A reusable filter on the calls of a job. */
export type ResearchJobChargeCondition = (
  charge: ModelAccessor<Contract, 'ResearchJobCharge', 'public'>,
) => DbCondition;
