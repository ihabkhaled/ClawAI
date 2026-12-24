import {
  VENDOR_TOOL_CONTROL_CHARACTERS,
  VENDOR_TOOL_METADATA_KEY,
  VENDOR_TOOL_MIN_SEARCHES_WHEN_GROUNDED,
  VENDOR_TOOL_SOURCE_TITLE_MAX_CHARS,
  VENDOR_TOOL_SOURCE_URL_MAX_CHARS,
  VENDOR_TOOL_SOURCE_URL_PATTERN,
} from '../constants/vendor-tool.constants';
import type {
  VendorToolReport,
  VendorToolReportInput,
  VendorToolSource,
} from '../types/vendor-tool.types';
import { normaliseCallCount } from './vendor-tool-price.utility';

/**
 * Pages a vendor returned, made safe to store and show: web links only, bounded, control characters removed,
 * duplicates dropped, at most `maxSources`. The text of a page title came from the internet and is never trusted.
 */
export function sanitiseVendorSources(
  raw: ReadonlyArray<{ url?: unknown; title?: unknown }>,
  maxSources: number,
): VendorToolSource[] {
  const limit = Number.isSafeInteger(maxSources) && maxSources > 0 ? maxSources : 0;
  const seen = new Set<string>();
  const kept: VendorToolSource[] = [];
  for (const entry of raw) {
    if (kept.length >= limit) break;
    if (typeof entry.url !== 'string') continue;
    const url = entry.url.replaceAll(VENDOR_TOOL_CONTROL_CHARACTERS, '').trim();
    if (
      url.length === 0 ||
      url.length > VENDOR_TOOL_SOURCE_URL_MAX_CHARS ||
      !VENDOR_TOOL_SOURCE_URL_PATTERN.test(url) ||
      seen.has(url)
    ) {
      continue;
    }
    seen.add(url);
    const title =
      typeof entry.title === 'string'
        ? entry.title
            .replaceAll(VENDOR_TOOL_CONTROL_CHARACTERS, ' ')
            .trim()
            .slice(0, VENDOR_TOOL_SOURCE_TITLE_MAX_CHARS)
        : '';
    kept.push({ url, title });
  }
  return kept;
}

/**
 * One count of what a response's vendor tools did, whichever vendor ran them. Claude and OpenAI-style replies state
 * their own counts; Gemini lists its search queries, and an answer that cites search pages but lists no query is
 * counted as one search (the vendor bills a grounded answer, so the charge never drops to zero on a missing list).
 */
export function vendorToolReportOf(
  response: VendorToolReportInput,
  maxSources: number,
): VendorToolReport {
  const units = response.vendorToolUnits;
  const usage = response.vendorToolUsage;
  const evidence = response.vendorToolEvidence;
  const groundedSources = evidence?.sources.length ?? 0;
  const geminiSearches =
    evidence === undefined
      ? 0
      : Math.max(
          normaliseCallCount(evidence.searchQueries),
          groundedSources > 0 && evidence.urlRetrievals === 0
            ? VENDOR_TOOL_MIN_SEARCHES_WHEN_GROUNDED
            : 0,
        );
  return {
    searchCalls:
      normaliseCallCount(units?.webSearchRequests) +
      normaliseCallCount(usage?.web_search_calls) +
      geminiSearches,
    fetchCalls:
      normaliseCallCount(units?.webFetchRequests) + normaliseCallCount(evidence?.urlRetrievals),
    codeRuns:
      normaliseCallCount(units?.codeExecutionRequests) +
      normaliseCallCount(usage?.code_execution_calls) +
      normaliseCallCount(evidence?.codeRuns),
    sources: sanitiseVendorSources(
      [
        ...(response.vendorToolSources ?? []),
        ...(usage?.sources ?? []),
        ...(evidence?.sources ?? []),
      ],
      maxSources,
    ),
  };
}

/** True when any vendor tool ran in this response. */
export function vendorToolsRan(report: VendorToolReport): boolean {
  return report.searchCalls + report.fetchCalls + report.codeRuns > 0 || report.sources.length > 0;
}

/**
 * What the assistant message records about vendor tools: the counts and the pages, under one key. Empty when none
 * ran. The answer that used them holds text the user did not write, so the caller also raises the outside-text flag.
 */
export function buildVendorToolMetaPart(
  response: VendorToolReportInput,
  maxSources: number,
): Record<string, unknown> {
  const report = vendorToolReportOf(response, maxSources);
  if (!vendorToolsRan(report)) return {};
  return {
    [VENDOR_TOOL_METADATA_KEY]: {
      searches: report.searchCalls,
      fetches: report.fetchCalls,
      codeRuns: report.codeRuns,
      sources: report.sources,
    },
  };
}
