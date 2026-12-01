import type { SearchProvider } from '../../../generated/prisma';
import type { ProviderCounters } from '../../search/types/search-provider-health.types';
import type { ProviderHealthRow } from '../types/research-governance.types';

/**
 * One provider's row. Only ids, the admin's name for it and counts: never its
 * base URL or secret. The failure rate counts calls that reached the provider;
 * a skipped call reached nothing.
 */
export const toProviderHealthRow = (
  provider: Pick<SearchProvider, 'id' | 'name' | 'kind' | 'enabled' | 'status'>,
  counters: ProviderCounters | undefined,
  breakerOpen: boolean,
): ProviderHealthRow => {
  const counted = counters ?? { ok: 0, failed: 0, timeout: 0, skipped: 0 };
  const reached = counted.ok + counted.failed + counted.timeout;
  return {
    id: provider.id,
    name: provider.name,
    kind: provider.kind,
    enabled: provider.enabled,
    status: provider.status,
    breakerOpen,
    ...counted,
    failureRate: reached === 0 ? null : (counted.failed + counted.timeout) / reached,
  };
};
