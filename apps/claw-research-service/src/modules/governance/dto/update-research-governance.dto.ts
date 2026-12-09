import { z } from 'zod';

import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { CLAIM_MODEL_DAILY_CAP_MAX_MICRO_USD } from '../../validation/constants/claim-model.constants';
import {
  LEVEL_COUNT,
  LEVEL_PAGES_MAX,
  LEVEL_PAGES_MIN,
  LEVEL_QUERIES_MAX,
  LEVEL_QUERIES_MIN,
  PLAN_MIN_DEPTH,
  SAFE_MAX_DEPTH,
  UNIT_COST_MICRO_USD_MAX,
} from '../constants/research-governance.constants';

const levelBudgetSchema = z
  .object({
    queries: z.number().int().min(LEVEL_QUERIES_MIN).max(LEVEL_QUERIES_MAX),
    pages: z.number().int().min(LEVEL_PAGES_MIN).max(LEVEL_PAGES_MAX),
  })
  .strict();

/** Six rows, depth 0-5. A deeper level never gets less than a shallower one. */
export const levelBudgetsSchema = z
  .array(levelBudgetSchema)
  .length(LEVEL_COUNT)
  .refine(
    (rows) =>
      rows.every((row, index) => {
        const previous = rows.at(index - 1);
        return (
          index === 0 ||
          (previous !== undefined && row.queries >= previous.queries && row.pages >= previous.pages)
        );
      }),
    { message: 'A deeper level cannot have fewer queries or pages than the one before it' },
  );

const unitPriceSchema = z.number().int().min(0).max(UNIT_COST_MICRO_USD_MAX);

export const unitCostsSchema = z
  .object({
    search: z.partialRecord(z.nativeEnum(SearchProviderKind), unitPriceSchema),
    platformCall: unitPriceSchema,
    pageFetch: unitPriceSchema,
    pageExtract: unitPriceSchema,
  })
  .strict();

export const updateResearchGovernanceSchema = z
  .object({
    level5Enabled: z.boolean(),
    mediaTranscriptionEnabled: z.boolean(),
    platformContentEnabled: z.boolean(),
    fallbackMaxDepth: z.number().int().min(PLAN_MIN_DEPTH).max(SAFE_MAX_DEPTH),
    /** Null puts the built-in table back. */
    levelBudgets: levelBudgetsSchema.nullable(),
    unitCosts: unitCostsSchema,
    claimCheckDailyCapMicroUsd: z.number().int().min(0).max(CLAIM_MODEL_DAILY_CAP_MAX_MICRO_USD),
  })
  .partial()
  .strict();

export type UpdateResearchGovernanceDto = z.infer<typeof updateResearchGovernanceSchema>;
