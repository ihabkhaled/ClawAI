import {
  ANTHROPIC_ALLOWED_CALLERS_DIRECT,
  ANTHROPIC_BLOCK_WEB_FETCH_RESULT,
  ANTHROPIC_BLOCK_WEB_SEARCH_RESULT,
  ANTHROPIC_CITATION_WEB_SEARCH_LOCATION,
  ANTHROPIC_CODE_EXECUTION_REQUESTS_FIELD,
  ANTHROPIC_CODE_EXECUTION_TOOL_NAME,
  ANTHROPIC_CODE_EXECUTION_TOOL_TYPE,
  ANTHROPIC_SERVER_TOOL_USE_FIELD,
  ANTHROPIC_SOURCE_TITLE_MAX_CHARS,
  ANTHROPIC_SOURCE_URL_PROTOCOLS,
  ANTHROPIC_WEB_FETCH_REQUESTS_FIELD,
  ANTHROPIC_WEB_FETCH_RESULT_ITEM,
  ANTHROPIC_WEB_FETCH_TOOL_NAME,
  ANTHROPIC_WEB_FETCH_TOOL_TYPE,
  ANTHROPIC_WEB_SEARCH_REQUESTS_FIELD,
  ANTHROPIC_WEB_SEARCH_RESULT_ITEM,
  ANTHROPIC_WEB_SEARCH_TOOL_NAME,
  ANTHROPIC_WEB_SEARCH_TOOL_TYPE,
} from '../constants/anthropic-vendor-tools.constants';
import type { AnthropicResponseBlock } from '../types/anthropic-message-shape.types';
import type {
  AnthropicServerToolSpec,
  AnthropicVendorSource,
  AnthropicVendorSourceOrigin,
  AnthropicVendorToolPolicy,
  AnthropicVendorToolUnits,
} from '../types/anthropic-vendor-tools.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readCount(record: Record<string, unknown>, field: string): number {
  const value: unknown = Reflect.get(record, field);
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function hasUses(maxUses: number): boolean {
  return Number.isInteger(maxUses) && maxUses >= 1;
}

// The vendor refuses both lists in one tool, so a list of allowed domains wins: it is the narrower choice.
function domainFilter(
  allowed: readonly string[] | undefined,
  blocked: readonly string[] | undefined,
): { allowed_domains?: string[]; blocked_domains?: string[] } {
  if (allowed !== undefined && allowed.length > 0) {
    return { allowed_domains: [...allowed] };
  }
  if (blocked !== undefined && blocked.length > 0) {
    return { blocked_domains: [...blocked] };
  }
  return {};
}

/**
 * The tool entries for one turn. Empty when nothing is allowed, so a policy that switches everything off
 * puts no tool in the request. A tool without a positive maximum of uses is left out: an uncapped vendor
 * tool is never sent.
 */
export function buildAnthropicVendorToolSpecs(
  policy: AnthropicVendorToolPolicy | undefined,
): AnthropicServerToolSpec[] {
  if (policy === undefined) {
    return [];
  }
  const specs: AnthropicServerToolSpec[] = [];
  const { webSearch, webFetch } = policy;
  if (webSearch !== undefined && hasUses(webSearch.maxUses)) {
    specs.push({
      type: ANTHROPIC_WEB_SEARCH_TOOL_TYPE,
      name: ANTHROPIC_WEB_SEARCH_TOOL_NAME,
      max_uses: webSearch.maxUses,
      allowed_callers: [...ANTHROPIC_ALLOWED_CALLERS_DIRECT],
      ...domainFilter(webSearch.allowedDomains, webSearch.blockedDomains),
    });
  }
  if (webFetch !== undefined && hasUses(webFetch.maxUses) && webFetch.maxContentTokens > 0) {
    specs.push({
      type: ANTHROPIC_WEB_FETCH_TOOL_TYPE,
      name: ANTHROPIC_WEB_FETCH_TOOL_NAME,
      max_uses: webFetch.maxUses,
      max_content_tokens: Math.floor(webFetch.maxContentTokens),
      allowed_callers: [...ANTHROPIC_ALLOWED_CALLERS_DIRECT],
      ...domainFilter(webFetch.allowedDomains, webFetch.blockedDomains),
    });
  }
  if (policy.codeExecution === true) {
    specs.push({
      type: ANTHROPIC_CODE_EXECUTION_TOOL_TYPE,
      name: ANTHROPIC_CODE_EXECUTION_TOOL_NAME,
    });
  }
  return specs;
}

/** Deep research never runs a vendor tool: its own pipeline gathers and cites the sources. */
export function vendorToolPolicyForSurface(
  policy: AnthropicVendorToolPolicy | undefined,
  surface: { deepResearch: boolean },
): AnthropicVendorToolPolicy | undefined {
  return surface.deepResearch ? undefined : policy;
}

/** Input tokens the PAYG hold must add for the results the allowed searches and fetches can bring in. */
export function vendorToolHoldTokens(policy: AnthropicVendorToolPolicy | undefined): number {
  if (policy === undefined || !(policy.holdTokensPerUse > 0)) {
    return 0;
  }
  const searchUses =
    policy.webSearch !== undefined && hasUses(policy.webSearch.maxUses)
      ? policy.webSearch.maxUses
      : 0;
  const fetchUses =
    policy.webFetch !== undefined && hasUses(policy.webFetch.maxUses) ? policy.webFetch.maxUses : 0;
  return Math.ceil((searchUses + fetchUses) * policy.holdTokensPerUse);
}

/** The units a response reports, or undefined when no vendor tool ran. */
export function readAnthropicVendorToolUnits(
  response: unknown,
): AnthropicVendorToolUnits | undefined {
  return isRecord(response) && isRecord(response['usage'])
    ? readAnthropicVendorToolUnitsFromUsage(response['usage'])
    : undefined;
}

export function readAnthropicVendorToolUnitsFromUsage(
  usage: unknown,
): AnthropicVendorToolUnits | undefined {
  const used = isRecord(usage) ? Reflect.get(usage, ANTHROPIC_SERVER_TOOL_USE_FIELD) : undefined;
  if (!isRecord(used)) {
    return undefined;
  }
  const units: AnthropicVendorToolUnits = {
    webSearchRequests: readCount(used, ANTHROPIC_WEB_SEARCH_REQUESTS_FIELD),
    webFetchRequests: readCount(used, ANTHROPIC_WEB_FETCH_REQUESTS_FIELD),
    codeExecutionRequests: readCount(used, ANTHROPIC_CODE_EXECUTION_REQUESTS_FIELD),
  };
  return units.webSearchRequests + units.webFetchRequests + units.codeExecutionRequests > 0
    ? units
    : undefined;
}

function toSource(
  url: unknown,
  title: unknown,
  origin: AnthropicVendorSourceOrigin,
): AnthropicVendorSource | undefined {
  if (typeof url !== 'string') {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (!ANTHROPIC_SOURCE_URL_PROTOCOLS.includes(parsed.protocol)) {
    return undefined;
  }
  const label =
    typeof title === 'string' && title.trim().length > 0 ? title.trim() : parsed.hostname;
  return { url: parsed.href, title: label.slice(0, ANTHROPIC_SOURCE_TITLE_MAX_CHARS), origin };
}

function searchResultSources(content: unknown): AnthropicVendorSource[] {
  // On a failed search `content` is one error object, not a list.
  if (!Array.isArray(content)) {
    return [];
  }
  return content.flatMap((item: unknown) => {
    if (!isRecord(item) || item['type'] !== ANTHROPIC_WEB_SEARCH_RESULT_ITEM) {
      return [];
    }
    const source = toSource(item['url'], item['title'], 'web_search');
    return source === undefined ? [] : [source];
  });
}

function fetchResultSources(content: unknown): AnthropicVendorSource[] {
  if (!isRecord(content) || content['type'] !== ANTHROPIC_WEB_FETCH_RESULT_ITEM) {
    return [];
  }
  const document = isRecord(content['content']) ? content['content'] : undefined;
  const source = toSource(content['url'], document?.['title'], 'web_fetch');
  return source === undefined ? [] : [source];
}

function citationSources(citations: unknown): AnthropicVendorSource[] {
  if (!Array.isArray(citations)) {
    return [];
  }
  return citations.flatMap((citation: unknown) => {
    if (!isRecord(citation) || citation['type'] !== ANTHROPIC_CITATION_WEB_SEARCH_LOCATION) {
      return [];
    }
    const source = toSource(citation['url'], citation['title'], 'citation');
    return source === undefined ? [] : [source];
  });
}

/** Result and citation blocks of one block, in one list (also read from a streamed block start). */
export function readAnthropicVendorBlockSources(block: unknown): AnthropicVendorSource[] {
  if (!isRecord(block)) {
    return [];
  }
  switch (block['type']) {
    case ANTHROPIC_BLOCK_WEB_SEARCH_RESULT:
      return searchResultSources(block['content']);
    case ANTHROPIC_BLOCK_WEB_FETCH_RESULT:
      return fetchResultSources(block['content']);
    default:
      return citationSources(block['citations']);
  }
}

/**
 * Distinct pages a reply drew on, in the order met, at most `maxSources`. The provider's encrypted content and
 * quoted text are never copied: only link and title reach a user.
 */
export function collectAnthropicVendorSources(
  blocks: readonly AnthropicResponseBlock[] | undefined,
  maxSources: number,
): AnthropicVendorSource[] {
  return blocks === undefined || !(maxSources >= 1)
    ? []
    : dedupeSources(blocks.flatMap(readAnthropicVendorBlockSources), maxSources);
}

export function dedupeSources(
  sources: readonly AnthropicVendorSource[],
  maxSources: number,
): AnthropicVendorSource[] {
  const seen = new Set<string>();
  const out: AnthropicVendorSource[] = [];
  for (const source of sources) {
    if (out.length >= maxSources) {
      break;
    }
    if (!seen.has(source.url)) {
      seen.add(source.url);
      out.push(source);
    }
  }
  return out;
}
