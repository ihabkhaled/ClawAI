import { type AggregateSelector } from '@prisma/orm-postgres/orm-client';

import { type PrismaModels } from '../../../generated/prisma/client';

export type LedgerAggregate = Parameters<
  Parameters<PrismaModels['WeightedUsageRecord']['aggregate']>[0]
>[0];

export type UsageSums = Record<
  | 'weightedTokens'
  | 'rawInputTokens'
  | 'rawCachedTokens'
  | 'rawCacheWriteTokens'
  | 'rawOutputTokens'
  | 'rawReasoningTokens',
  AggregateSelector<number | null>
>;
