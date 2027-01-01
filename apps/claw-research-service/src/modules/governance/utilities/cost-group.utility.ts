import type { CostGroupRecord, CostGroupRow } from '../types/research-cost-record.types';

/** How each column of a grouped cost query is decoded; the sums are cast to `bigint` in the SQL. */
export const COST_GROUP_COLUMNS = {
  ref: { codecId: 'pg/text@1', nullable: true },
  userId: { codecId: 'pg/text@1', nullable: true },
  searchCalls: { codecId: 'pg/int8@1', nullable: true },
  platformCalls: { codecId: 'pg/int8@1', nullable: true },
  pageFetches: { codecId: 'pg/int8@1', nullable: true },
  pageExtracts: { codecId: 'pg/int8@1', nullable: true },
  costMicroUsd: { codecId: 'pg/int8@1', nullable: true },
  lastAt: { codecId: 'pg/timestamp-date@1', nullable: true },
} as const;

const toCount = (value: bigint | null): number | null => (value === null ? null : Number(value));

export function toCostGroup(row: CostGroupRow): CostGroupRecord {
  return {
    ref: row.ref,
    userId: row.userId,
    sums: {
      searchCalls: toCount(row.searchCalls),
      platformCalls: toCount(row.platformCalls),
      pageFetches: toCount(row.pageFetches),
      pageExtracts: toCount(row.pageExtracts),
      costMicroUsd: row.costMicroUsd,
    },
    lastAt: row.lastAt,
  };
}

export function emptyCostGroup(): CostGroupRecord {
  return toCostGroup({
    ref: null,
    userId: null,
    searchCalls: null,
    platformCalls: null,
    pageFetches: null,
    pageExtracts: null,
    costMicroUsd: null,
    lastAt: null,
  });
}
