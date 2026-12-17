import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';

/**
 * What a row's own shape makes it: an actor row, or a row that names a platform read (`publicConfig.read`), is
 * for Deep research jobs only, whatever the caller sent. Chat research can never select it (ADR-309).
 * Returns nothing to set for an ordinary search row.
 */
export function jobOnlyFlagsOf(
  kind: string,
  publicConfig: unknown,
): { deepResearchOnly: true; purpose?: 'PLATFORM_READ' } | null {
  const config =
    typeof publicConfig === 'object' && publicConfig !== null
      ? (publicConfig as Record<string, unknown>)
      : {};
  if (config['read'] !== undefined) {
    return { deepResearchOnly: true, purpose: 'PLATFORM_READ' };
  }
  return kind === (SearchProviderKind.ACTOR_RUN as string) ? { deepResearchOnly: true } : null;
}
