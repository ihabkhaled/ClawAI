import { CAPTION_MAX_TRACKS_PER_RUN } from '../../../common/constants/media-research.constants';
import { RESEARCH_GOOGLE_BUDGETS } from '../../../common/constants/research-engine.constants';
import {
  WORST_CASE_DIRECT_PAGES,
  WORST_CASE_PLATFORM_CALLS,
} from '../constants/research-governance.constants';
import { ResearchSpendKind } from '../enums/research-spend-kind.enum';
import type {
  LevelBudget,
  SpendTotals,
  SpendUnit,
  UnitCosts,
} from '../types/research-governance.types';

/** The admin's estimated price of one call of this unit; 0 when none is set. */
export const unitPriceOf = (unit: SpendUnit, prices: UnitCosts): number => {
  switch (unit.kind) {
    case ResearchSpendKind.SEARCH:
      return new Map(Object.entries(prices.search)).get(unit.providerKind ?? '') ?? 0;
    case ResearchSpendKind.PLATFORM:
      return prices.platformCall;
    case ResearchSpendKind.FETCH:
      return prices.pageFetch;
    case ResearchSpendKind.EXTRACT:
      return prices.pageExtract;
    case ResearchSpendKind.MEDIA:
      return 0;
  }
};

/** The measured cost when the unit carries one, else its count at the admin's price. */
export const unitCostOf = (unit: SpendUnit, prices: UnitCosts): number =>
  unit.costMicroUsd ?? unit.units * unitPriceOf(unit, prices);

const unitsOfKind = (units: readonly SpendUnit[], kind: ResearchSpendKind): number =>
  units.reduce((total, unit) => (unit.kind === kind ? total + unit.units : total), 0);

/** Exact counts per kind, and the estimated cost at today's prices. */
export const totalsOf = (units: readonly SpendUnit[], prices: UnitCosts): SpendTotals => ({
  searchCalls: unitsOfKind(units, ResearchSpendKind.SEARCH),
  platformCalls: unitsOfKind(units, ResearchSpendKind.PLATFORM),
  pageFetches: unitsOfKind(units, ResearchSpendKind.FETCH),
  pageExtracts: unitsOfKind(units, ResearchSpendKind.EXTRACT),
  mediaSeconds: unitsOfKind(units, ResearchSpendKind.MEDIA),
  costMicroUsd: units.reduce((total, unit) => total + unitCostOf(unit, prices), 0),
});

/**
 * What one run at this depth could cost at most: every query on every priced
 * provider, the Google result pages, the platform calls, every page opened and
 * the caption files read on top of the page budget.
 * Deliberately high: it is only used to hold money for a deep run.
 */
export const worstCaseRunCost = (depth: number, level: LevelBudget, prices: UnitCosts): number => {
  const allProviders = Object.values(prices.search).reduce((total, price) => total + price, 0);
  const googlePages = RESEARCH_GOOGLE_BUDGETS.at(depth)?.primaryPages ?? 0;
  const pages = level.pages + WORST_CASE_DIRECT_PAGES;
  return (
    level.queries * allProviders +
    googlePages * (new Map(Object.entries(prices.search)).get('SERPAPI') ?? 0) +
    WORST_CASE_PLATFORM_CALLS * prices.platformCall +
    pages * (prices.pageFetch + prices.pageExtract) +
    CAPTION_MAX_TRACKS_PER_RUN * prices.pageFetch
  );
};

export const hasAnyPrice = (prices: UnitCosts): boolean =>
  prices.platformCall > 0 ||
  prices.pageFetch > 0 ||
  prices.pageExtract > 0 ||
  Object.values(prices.search).some((price) => price > 0);

/** The first instant of the UTC calendar month of `now`. */
export const utcMonthStart = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/** The first instant of the UTC day of `now`. */
export const utcDayStart = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

export const runLedgerKey = (runId: string): string => `run:${runId}`;

export const directLedgerKey = (userId: string, day: Date): string =>
  `direct:${userId}:${day.toISOString().slice(0, 10)}`;
