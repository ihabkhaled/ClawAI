import { MS_PER_DAY } from '../constants/research-governance.constants';
import { utcDayStart } from './spend-cost.utility';
import type { ResearchThreadRefKind } from '../enums/research-thread-ref-kind.enum';
import type { CostGroupRecord, CostRefCount } from '../types/research-cost-record.types';
import type { CostGroupSums, ThreadCostRow, UserCostRow } from '../types/research-governance.types';

/** The window of `days` UTC calendar days that ends today. */
export const reportSince = (days: number, now: Date): Date =>
  new Date(utcDayStart(now).getTime() - (days - 1) * MS_PER_DAY);

export const sumsOf = (record: CostGroupRecord): CostGroupSums => ({
  searchCalls: record.sums.searchCalls ?? 0,
  platformCalls: record.sums.platformCalls ?? 0,
  pageFetches: record.sums.pageFetches ?? 0,
  pageExtracts: record.sums.pageExtracts ?? 0,
  costMicroUsd: Number(record.sums.costMicroUsd ?? 0),
});

const countFor = (counts: readonly CostRefCount[], ref: string): number =>
  counts.find((entry) => entry.ref === ref)?.count ?? 0;

export const toUserRow = (
  record: CostGroupRecord,
  runs: readonly CostRefCount[],
  deep: readonly CostRefCount[],
): UserCostRow => ({
  userId: record.ref ?? '',
  runs: countFor(runs, record.ref ?? ''),
  deepRuns: countFor(deep, record.ref ?? ''),
  lastAt: record.lastAt?.toISOString() ?? null,
  ...sumsOf(record),
});

export const toThreadRow = (
  refKind: ResearchThreadRefKind,
  record: CostGroupRecord,
  runs: readonly CostRefCount[],
  deep: readonly CostRefCount[],
): ThreadCostRow => ({
  refKind,
  ref: record.ref ?? '',
  userId: record.userId ?? '',
  runs: countFor(runs, record.ref ?? ''),
  deepRuns: countFor(deep, record.ref ?? ''),
  lastAt: record.lastAt?.toISOString() ?? null,
  ...sumsOf(record),
});

/** Dearest first; with no unit price every cost is 0, so the call counts decide. */
export const bySpend = (left: CostGroupSums, right: CostGroupSums): number =>
  right.costMicroUsd - left.costMicroUsd ||
  right.searchCalls - left.searchCalls ||
  right.pageFetches - left.pageFetches;
