import type { ModelAccessor, ModelCallbackTools } from '@prisma/orm-postgres/orm-client';

import type { Contract } from '../../../generated/prisma';

/**
 * Read pages first. PostgreSQL orders a boolean, the ORM's types do not, so the column goes through as a raw
 * expression with an orderable codec; the SQL is the plain column.
 */
export const byFetched = (
  source: ModelAccessor<Contract, 'ResearchJobSource', 'public'>,
  { fns }: ModelCallbackTools<Contract, 'ResearchJobSource', 'public', undefined>,
): ReturnType<ModelAccessor<Contract, 'ResearchJobSource', 'public'>['score']['desc']> =>
  fns.raw`${source.fetched}`.returns('pg/int4@1').desc();
