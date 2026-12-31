import {
  SERPAPI_DEFAULT_ENGINE,
  SERPAPI_ENGINES,
  SERPAPI_QUERY_PARAM_PATTERN,
  SERPAPI_RESERVED_PARAMS,
} from '../../../common/constants/serpapi-engines.constants';
import {
  SERPAPI_COUNTRY_PATTERN,
  SERPAPI_HL_ALIASES,
  SERPAPI_RESULTS_PER_PAGE,
} from '../../../common/constants/search.constants';
import { RESEARCH_LANGUAGE_CODE_PATTERN } from '../../../common/constants/research-engine.constants';
import { googleDateRangeOf, publishedRangeOf } from './search-date-filter.utility';
import type { SerpApiEngineSpec } from '../types/serpapi-engine.types';
import type { SearchAdapterPublicConfig, SearchRequest } from '../types/search.types';

/** A row's engine and query parameter, already checked against the allow-list. */
export type SerpApiEngineChoice = { engine: string; queryParam: string; spec: SerpApiEngineSpec };

/**
 * Why a row's `engine` / `queryParam` cannot be used, or null when they can (both missing is fine: Google, `q`).
 * One check serves the save path and the search path, so a row that could not be saved cannot be used either.
 */
export function serpApiEngineConfigProblem(publicConfig: SearchAdapterPublicConfig): string | null {
  const { engine, queryParam } = publicConfig;
  if (engine !== undefined && (typeof engine !== 'string' || !SERPAPI_ENGINES.has(engine))) {
    return 'engine is not a supported SerpApi engine';
  }
  if (
    queryParam !== undefined &&
    (typeof queryParam !== 'string' ||
      !SERPAPI_QUERY_PARAM_PATTERN.test(queryParam) ||
      SERPAPI_RESERVED_PARAMS.has(queryParam))
  ) {
    return 'queryParam is not a usable parameter name';
  }
  return null;
}

/** The engine a row uses; throws a fixed sentence for an unsupported choice. */
export function resolveSerpApiEngine(publicConfig: SearchAdapterPublicConfig): SerpApiEngineChoice {
  if (serpApiEngineConfigProblem(publicConfig) !== null) {
    throw new Error('SerpApi engine configuration is not supported');
  }
  const engine =
    typeof publicConfig['engine'] === 'string' ? publicConfig['engine'] : SERPAPI_DEFAULT_ENGINE;
  const spec = SERPAPI_ENGINES.get(engine) as SerpApiEngineSpec;
  const queryParam =
    typeof publicConfig['queryParam'] === 'string' ? publicConfig['queryParam'] : spec.queryParam;
  return { engine, queryParam, spec };
}

/** True when the engine cannot go past its first page, so a deeper `start` has nothing to ask for. */
export function isPastLastPage(choice: SerpApiEngineChoice, request: SearchRequest): boolean {
  return choice.spec.paging.style === 'NONE' && request.start !== undefined && request.start > 0;
}

/**
 * The query string of one call. Google keeps its exact old order and parameters; every other engine gets
 * only the parameters its documentation lists.
 */
export function buildSerpApiParams(
  choice: SerpApiEngineChoice,
  request: SearchRequest,
  apiKey: string,
): URLSearchParams {
  const { spec } = choice;
  const params = new URLSearchParams({ engine: choice.engine, [choice.queryParam]: request.query });
  if (spec.count !== null) {
    const count =
      spec.count.max === null ? request.maxResults : Math.min(request.maxResults, spec.count.max);
    params.set(spec.count.param, String(count));
  }
  params.set('api_key', apiKey);
  const start = request.start ?? 0;
  if (start > 0 && spec.paging.style !== 'NONE') {
    const value =
      spec.paging.style === 'OFFSET'
        ? start + spec.paging.firstValue
        : Math.floor(start / SERPAPI_RESULTS_PER_PAGE) + spec.paging.firstValue;
    params.set(spec.paging.param, String(value));
  }
  const language = request.filters?.['language'];
  if (
    spec.languageParam !== null &&
    typeof language === 'string' &&
    RESEARCH_LANGUAGE_CODE_PATTERN.test(language)
  ) {
    const code = spec.languageAliases ? (SERPAPI_HL_ALIASES.get(language) ?? language) : language;
    params.set(spec.languageParam, code);
  }
  const country = request.filters?.['country'];
  if (
    spec.countryParam !== null &&
    typeof country === 'string' &&
    SERPAPI_COUNTRY_PATTERN.test(country)
  ) {
    params.set(spec.countryParam, country);
  }
  const range =
    choice.engine === SERPAPI_DEFAULT_ENGINE
      ? googleDateRangeOf(publishedRangeOf(request.filters))
      : null;
  if (range !== null) {
    params.set('tbs', range);
  }
  return params;
}

/** A result row with the engine's own text and date keys under the names the row schema reads. */
export function normalizeSerpApiRow(item: unknown, spec: SerpApiEngineSpec): unknown {
  if (
    typeof item !== 'object' ||
    item === null ||
    (spec.snippetKey === 'snippet' && (spec.dateKey === 'date' || spec.dateKey === null))
  ) {
    return item;
  }
  const row = item as Record<string, unknown>;
  return {
    ...row,
    snippet: row[spec.snippetKey],
    date: spec.dateKey === null ? undefined : row[spec.dateKey],
  };
}
