import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';

/**
 * A provider row only a Deep research job may use: a paid vendor read of public content (ADR-309). Chat research
 * never reaches one: its selection leaves these rows out, an explicit pick of one is refused as disabled, and the
 * actor adapter refuses a call that carries no job. Three signs, any one is enough, so a row edited in the
 * database cannot slip through on one flag alone.
 */
export function isJobOnlyProvider(provider: {
  kind: string;
  deepResearchOnly?: boolean | undefined;
  purpose?: string | undefined;
}): boolean {
  return (
    provider.deepResearchOnly === true ||
    (provider.purpose ?? 'SEARCH') !== 'SEARCH' ||
    provider.kind === (SearchProviderKind.ACTOR_RUN as string)
  );
}
