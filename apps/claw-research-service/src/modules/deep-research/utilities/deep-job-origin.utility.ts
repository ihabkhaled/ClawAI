import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { DEEP_JOB_ORIGIN_HOSTS } from '../constants/deep-evidence.constants';
import type { SearchProvider } from '../../../generated/prisma';
import type { DeepJobHit } from '../types/deep-research.types';

type OriginRow = Pick<SearchProvider, 'id' | 'kind' | 'publicConfig' | 'baseUrl'>;

const fieldOf = (value: unknown, name: string): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? new Map(Object.entries(value)).get(name)
    : undefined;

/**
 * Whose index a row answers from, whichever vendor sells it (plan 6.8, C15): the engine the row is set to, else
 * the engine its kind or address stands for, else the row itself. Two vendors of one engine are one opinion.
 */
export function originEngineOf(row: OriginRow): string {
  const request = fieldOf(fieldOf(row.publicConfig, 'mapping'), 'request');
  const named = fieldOf(row.publicConfig, 'engine') ?? fieldOf(fieldOf(request, 'fixed'), 'engine');
  if (typeof named === 'string' && named !== '') {
    return named.toLowerCase();
  }
  if (row.kind === SearchProviderKind.BRAVE) {
    return 'brave';
  }
  if (row.kind === SearchProviderKind.SERPAPI) {
    return 'google';
  }
  const host = URL.canParse(row.baseUrl) ? new URL(row.baseUrl).hostname : '';
  const known = DEEP_JOB_ORIGIN_HOSTS.find(
    ([suffix]) => host === suffix || host.endsWith(`.${suffix}`),
  );
  return known?.[1] ?? row.id;
}

/**
 * One hit per page, query and engine of origin: the best-ranked one, with the fuller provider text and either read
 * mark. A hit without an origin (an academic or social source) is left as it is.
 */
export function onePerOrigin(hits: readonly DeepJobHit[]): DeepJobHit[] {
  const byKey = new Map<string, DeepJobHit>();
  for (const [position, hit] of hits.entries()) {
    const key =
      hit.origin === undefined
        ? String(position)
        : JSON.stringify([hit.canonicalKey, hit.query, hit.origin]);
    const kept = byKey.get(key);
    byKey.set(key, kept === undefined ? hit : bestOf(kept, hit));
  }
  return [...byKey.values()];
}

function bestOf(kept: DeepJobHit, next: DeepJobHit): DeepJobHit {
  const best = next.score > kept.score ? next : kept;
  const fuller = (next.providerText?.length ?? 0) > (kept.providerText?.length ?? 0) ? next : kept;
  return {
    ...best,
    ...(fuller.providerText === undefined ? {} : { providerText: fuller.providerText }),
    ...(kept.providerRead === true || next.providerRead === true ? { providerRead: true } : {}),
  };
}
