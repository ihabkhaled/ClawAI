import { RESEARCH_FREE_WHEN_UNPRICED_KINDS } from '../../../common/constants/research-usage.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import type { SearchProvider } from '../../../generated/prisma';
import { parseGenericMapping } from '../../search/utilities/generic-http-config.utility';
import type { UnitCosts } from '../../governance/types/research-governance.types';
import type { SearchExecutionResult } from '../../search/types/search-execution-result.types';
import type { DeepJobEngine } from '../types/deep-discovery.types';

/** Kinds that answer without a key of their own (a self-hosted engine, or one that borrows the connector's key). */
const KEYLESS_KINDS: ReadonlySet<string> = new Set([
  SearchProviderKind.SEARXNG,
  SearchProviderKind.OLLAMA_WEB,
]);

/** True when the row's mapping says it needs no credential (`auth.in === 'NONE'`). */
function mappingNeedsNoKey(row: Pick<SearchProvider, 'publicConfig'>): boolean {
  const config = row.publicConfig;
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return false;
  }
  const auth = new Map(Object.entries(config)).get('mapping');
  if (typeof auth !== 'object' || auth === null) {
    return false;
  }
  const inside = new Map(Object.entries(auth)).get('auth');
  return (
    typeof inside === 'object' &&
    inside !== null &&
    new Map(Object.entries(inside)).get('in') === 'NONE'
  );
}

/** A row without the key its kind needs would only fail: it is skipped, not asked. */
export function rowHasWhatItNeeds(
  row: Pick<SearchProvider, 'kind' | 'encryptedSecret' | 'publicConfig'>,
): boolean {
  return (
    KEYLESS_KINDS.has(row.kind) ||
    mappingNeedsNoKey(row) ||
    (row.encryptedSecret !== null && row.encryptedSecret !== '')
  );
}

/** What one call of this row is estimated to cost: the dearer of the row's own price and the admin's price of its kind. */
export function callPriceOf(row: SearchProvider, prices: UnitCosts): number {
  return Math.max(row.costMicroUsdPerCall ?? 0, kindPriceOf(row, prices));
}

/** What the search service books for one answered call: the row's own price, else the admin's price of its kind. */
export function bookedPriceOf(row: SearchProvider, prices: UnitCosts): number {
  return row.costMicroUsdPerCall ?? kindPriceOf(row, prices);
}

/**
 * What the job still has to book for an answered call, on top of what the search service booked. It counts the
 * requests that were really sent, so a cached answer adds nothing. An answer with no provider outcome is a search
 * that gave up after sending and gave its units back: nothing is booked yet, so the whole price is.
 */
export function unbookedCostOf(
  engine: DeepJobEngine,
  answer: Pick<SearchExecutionResult, 'providers' | 'searchRequestCount'>,
): number {
  const booked = answer.providers.length === 0 ? 0 : engine.bookedPriceMicroUsd;
  return (engine.callPriceMicroUsd - booked) * answer.searchRequestCount;
}

function isPriced(row: SearchProvider, prices: UnitCosts): boolean {
  return (
    row.costMicroUsdPerCall !== null ||
    kindPriceOf(row, prices) > 0 ||
    RESEARCH_FREE_WHEN_UNPRICED_KINDS.has(row.kind)
  );
}

/** The admin's price of the row's kind; 0 when none is set. */
function kindPriceOf(row: Pick<SearchProvider, 'kind'>, prices: UnitCosts): number {
  return new Map(Object.entries(prices.search)).get(row.kind) ?? 0;
}

/**
 * A generic row whose mapping cannot go deeper sends no request for page 2: asking it would only
 * record a finished search that never happened.
 */
function cannotPage(row: Pick<SearchProvider, 'kind' | 'publicConfig'>): boolean {
  if (row.kind !== SearchProviderKind.GENERIC_HTTP) {
    return false;
  }
  const style = parseGenericMapping(row.publicConfig)?.paging.style;
  return style === 'NONE' || style === 'PAGES_IN_ONE_CALL';
}

/** The rows a job asks: those with what they need, each with an estimated call price. */
export function enginesOf(rows: readonly SearchProvider[], prices: UnitCosts): DeepJobEngine[] {
  return rows
    .filter((row) => rowHasWhatItNeeds(row))
    .map((row) => ({
      row,
      callPriceMicroUsd: callPriceOf(row, prices),
      bookedPriceMicroUsd: bookedPriceOf(row, prices),
      priced: isPriced(row, prices),
      ...(cannotPage(row) ? { maxPages: 1 } : {}),
    }));
}

/** The most one query can cost: every engine asked for every page. Used to keep a job under its money cap. */
export function queryCostOf(engines: readonly DeepJobEngine[], pagesPerQuery: number): number {
  return engines.reduce(
    (total, engine) =>
      total + engine.callPriceMicroUsd * Math.min(pagesPerQuery, engine.maxPages ?? pagesPerQuery),
    0,
  );
}
