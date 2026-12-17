import { SERPAPI_ENGINES } from '../../../common/constants/serpapi-engines.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import type { ProviderKindEngine } from '../types/provider-kind-catalogue.types';

/** Words for the admin form; an engine added to `SERPAPI_ENGINES` without one shows its code. */
const ENGINE_LABELS: ReadonlyMap<string, string> = new Map([
  ['google', 'Google'],
  ['google_scholar', 'Google Scholar'],
  ['bing', 'Bing'],
  ['yandex', 'Yandex'],
  ['naver', 'Naver'],
  ['baidu', 'Baidu'],
  ['youtube', 'YouTube'],
  ['pinterest', 'Pinterest'],
]);

/** The engines a kind offers: SERPAPI has the `SERPAPI_ENGINES` allow-list, every other kind none. */
export function providerKindEngines(kind: string): ProviderKindEngine[] {
  if (kind !== SearchProviderKind.SERPAPI) {
    return [];
  }
  return [...SERPAPI_ENGINES].map(([engine, spec]) => ({
    engine,
    label: ENGINE_LABELS.get(engine) ?? engine,
    queryParam: spec.queryParam,
    resultsKey: spec.resultsKey,
    pagingStyle: spec.paging.style,
    supportsCountry: spec.countryParam !== null,
    supportsLanguage: spec.languageParam !== null,
  }));
}
