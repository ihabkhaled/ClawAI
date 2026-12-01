import { z } from 'zod';

import {
  COST_REPORT_DEFAULT_DAYS,
  COST_REPORT_DEFAULT_LIMIT,
  COST_REPORT_MAX_DAYS,
  COST_REPORT_MAX_LIMIT,
} from '../constants/research-governance.constants';
import { ResearchCostGroupBy } from '../enums/research-cost-group-by.enum';

export const researchCostQuerySchema = z
  .object({
    days: z.coerce
      .number()
      .int()
      .min(1)
      .max(COST_REPORT_MAX_DAYS)
      .default(COST_REPORT_DEFAULT_DAYS),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(COST_REPORT_MAX_LIMIT)
      .default(COST_REPORT_DEFAULT_LIMIT),
    groupBy: z.nativeEnum(ResearchCostGroupBy).default(ResearchCostGroupBy.USER),
  })
  .strict();

export type ResearchCostQueryDto = z.infer<typeof researchCostQuerySchema>;
