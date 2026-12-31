import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { RESEARCH_LANGUAGE_CODE_PATTERN } from '../../../common/constants/research-engine.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { SERPAPI_COUNTRY_PATTERN } from '../../../common/constants/search.constants';
import { trimTrailing } from '../../../common/utilities/trim-trailing.utility';
import { GENERIC_FILTER_VALUE_PATTERN } from '../constants/generic-http.constants';
import { parseGenericMapping } from './generic-http-config.utility';
import type { SearchProvider } from '../../../generated/prisma';
import type { GenericHttpMapping } from '../schemas/generic-http-mapping.schema';
import type { GenericCall, GenericCallPlan } from '../types/generic-http.types';
import type { SearchRequest } from '../types/search.types';

type Scalar = string | number | boolean;

/** The value of a filter the caller set, when it is the shape this adapter passes on; else undefined. */
function filterOf(request: SearchRequest, name: string, pattern: RegExp): string | undefined {
  const value = Reflect.get(request.filters ?? {}, name) as unknown;
  return typeof value === 'string' && pattern.test(value) ? value : undefined;
}

/**
 * The calls one search takes. `start` (the deeper-page offset the search execution sets) moves a PAGE or
 * OFFSET provider on; a provider with no way to go deeper answers nothing for it, with no call made.
 */
export function planGenericCalls(
  mapping: GenericHttpMapping,
  request: SearchRequest,
): GenericCallPlan {
  const { paging } = mapping;
  const start = request.start ?? 0;
  const perCall = Math.min(paging.perPage, mapping.request.countMax ?? paging.perPage);
  const wanted = request.maxResults;
  const pages = Math.min(paging.maxPages, Math.max(1, Math.ceil(wanted / perCall)));
  switch (paging.style) {
    case 'NONE':
      return start > 0
        ? []
        : [{ count: Math.min(wanted, perCall), pageValue: null, billedPages: 1 }];
    case 'PAGES_IN_ONE_CALL':
      return start > 0 ? [] : [{ count: perCall, pageValue: pages, billedPages: pages }];
    case 'PAGE': {
      const first = (paging.firstPage ?? 1) + Math.floor(start / perCall);
      return Array.from({ length: pages }, (_unused, index) => ({
        count: perCall,
        pageValue: first + index,
        billedPages: 1,
      }));
    }
    case 'OFFSET':
      return Array.from({ length: pages }, (_unused, index) => ({
        count: perCall,
        pageValue: start + index * perCall,
        billedPages: 1,
      }));
  }
}

/** The pages a vendor bills for the first call of this search; 1 for every row that is not a custom provider. */
export function firstCallBilledPages(
  row: Pick<SearchProvider, 'kind' | 'publicConfig'>,
  request: SearchRequest,
): number {
  if (String(row.kind) !== String(SearchProviderKind.GENERIC_HTTP)) {
    return 1;
  }
  const mapping = parseGenericMapping(row.publicConfig);
  return mapping === null ? 1 : (planGenericCalls(mapping, request)[0]?.billedPages ?? 1);
}

/** Every parameter of one call, fixed ones first, in the order they are sent. */
function parametersOf(
  mapping: GenericHttpMapping,
  request: SearchRequest,
  query: string,
  count: number,
  pageValue: number | null,
): Array<[string, Scalar]> {
  const { request: shape, paging } = mapping;
  const entries: Array<[string, Scalar]> = Object.entries(shape.fixed ?? {});
  entries.push([shape.queryParam, query]);
  if (shape.countParam !== undefined) {
    entries.push([shape.countParam, count]);
  }
  const country = filterOf(request, 'country', SERPAPI_COUNTRY_PATTERN);
  if (shape.countryParam !== undefined && country !== undefined) {
    entries.push([shape.countryParam, country]);
  }
  const language = filterOf(request, 'language', RESEARCH_LANGUAGE_CODE_PATTERN);
  if (shape.languageParam !== undefined && language !== undefined) {
    entries.push([shape.languageParam, language]);
  }
  const freshness = filterOf(request, 'freshness', GENERIC_FILTER_VALUE_PATTERN);
  if (shape.freshnessParam !== undefined && freshness !== undefined) {
    entries.push([shape.freshnessParam, freshness]);
  }
  if (paging.param !== undefined && pageValue !== null) {
    entries.push([paging.param, pageValue]);
  }
  return entries;
}

/**
 * The URL a call goes to, checked before any key is put on it: it must stay under the row's base URL, be
 * http(s), carry no credentials and not be a metadata address. The key (a query parameter, when the
 * mapping says so) is added AFTER the check, so no message of the check can hold it.
 */
export function genericCallUrl(baseUrl: string, path: string): URL {
  const root = trimTrailing(baseUrl, '/');
  // `root` is the operator-configured base URL, never the request being built, so declaring its
  // host is the connector pattern, not a URL authorising itself (TD-040).
  return assertSafeRequestUrl(`${root}${path}`, declaredHost(root));
}

/** The method, URL, headers and body of one call. The key is in a header or the query, as the mapping says. */
export function buildGenericCall(
  mapping: GenericHttpMapping,
  baseUrl: string,
  apiKey: string,
  input: {
    request: SearchRequest;
    query: string;
    count: number;
    pageValue: number | null;
    path?: string;
  },
): GenericCall {
  const url = genericCallUrl(baseUrl, input.path ?? mapping.request.path);
  const headers: Record<string, string> = { Accept: 'application/json' };
  const { auth } = mapping;
  if (auth.in === 'HEADER' && auth.name !== undefined) {
    headers[auth.name] = auth.scheme === undefined ? apiKey : `${auth.scheme} ${apiKey}`;
  }
  if (auth.in === 'QUERY' && auth.name !== undefined) {
    url.searchParams.set(auth.name, apiKey);
  }
  const entries = parametersOf(mapping, input.request, input.query, input.count, input.pageValue);
  if (mapping.request.method === 'POST') {
    headers['Content-Type'] = 'application/json';
    const payload = Object.fromEntries(entries);
    const body = mapping.request.bodyShape === 'ARRAY' ? [payload] : payload;
    return { method: 'POST', url, headers, body: JSON.stringify(body) };
  }
  for (const [name, value] of entries) {
    url.searchParams.set(name, String(value));
  }
  return { method: 'GET', url, headers, body: null };
}
