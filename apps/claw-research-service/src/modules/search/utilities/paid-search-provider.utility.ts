import { RESEARCH_FREE_WHEN_UNPRICED_KINDS } from '../../../common/constants/research-usage.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import type { BilledProviderRow } from '../types/search-provider-selection.types';

/**
 * Does a call to this row cost money? Every kind does, except the ones that are free while the row names no price
 * (`RESEARCH_FREE_WHEN_UNPRICED_KINDS`). A custom row with no price counts as paid: what it bills is unknown.
 */
export function isPaidSearchProvider(provider: BilledProviderRow): boolean {
  return (
    !RESEARCH_FREE_WHEN_UNPRICED_KINDS.has(provider.kind) || (provider.costMicroUsdPerCall ?? 0) > 0
  );
}

/**
 * The account a call is counted against. A built-in kind is one vendor account. A custom row names its vendor
 * (the rows of one vendor share a key); one that names none is counted on its own.
 */
export function searchVendorOf(provider: BilledProviderRow): string {
  return String(provider.kind) === String(SearchProviderKind.GENERIC_HTTP)
    ? (provider.vendor ?? provider.id)
    : provider.kind;
}
