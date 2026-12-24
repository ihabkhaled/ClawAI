// Vendor-run tools (web search, code execution) on the Responses API, for OpenAI
// and xAI. Pure: no I/O, no logger.

import { asRecord } from '@claw/shared-utilities';

import {
  GROK_PROVIDER,
  GROK_WEB_SEARCH_MAX_DOMAINS,
  OPENAI_CODE_CONTAINER_MEMORY_LIMIT,
  OPENAI_WEB_SEARCH_MAX_DOMAINS,
  VENDOR_CODE_CALL_ITEM,
  VENDOR_CODE_TOOL_TYPE,
  VENDOR_DOMAIN_SCHEME_PATTERN,
  VENDOR_SOURCE_URL_PATTERN,
  VENDOR_URL_CITATION_TYPE,
  VENDOR_WEB_SEARCH_CALL_ITEM,
  VENDOR_WEB_SEARCH_TOOL_TYPE,
} from '../constants/vendor-server-tools.constants';
import { OPENAI_PROVIDER } from '../constants/openai-request-shape.constants';
import type {
  VendorServerToolEntry,
  VendorServerTools,
  VendorServerToolSource,
  VendorServerToolsSpec,
  VendorServerToolUsage,
  VendorServerToolVendor,
  VendorWebSearchSpec,
  VendorWebSearchTool,
} from '../types/vendor-server-tools.types';

export function vendorOfProvider(provider: string): VendorServerToolVendor | undefined {
  if (provider === OPENAI_PROVIDER) {
    return 'OPENAI';
  }
  return provider === GROK_PROVIDER ? 'GROK' : undefined;
}

export function hasVendorServerTools(spec: VendorServerToolsSpec | undefined): boolean {
  return spec?.webSearch !== undefined || spec?.codeExecution !== undefined;
}

// True when this turn must go to `/responses` because it carries a vendor tool.
export function carriesVendorServerTools(
  provider: string,
  serverTools: VendorServerTools | undefined,
): serverTools is VendorServerTools {
  return (
    serverTools !== undefined &&
    hasVendorServerTools(serverTools.spec) &&
    vendorOfProvider(provider) === serverTools.vendor
  );
}

export function buildVendorServerToolEntries(
  serverTools: VendorServerTools,
): VendorServerToolEntry[] {
  const { vendor, spec } = serverTools;
  const entries: VendorServerToolEntry[] = [];
  if (spec.webSearch !== undefined) {
    entries.push(toWebSearchTool(vendor, spec.webSearch));
  }
  if (spec.codeExecution !== undefined) {
    entries.push(
      vendor === 'OPENAI'
        ? {
            type: VENDOR_CODE_TOOL_TYPE,
            container: { type: 'auto', memory_limit: OPENAI_CODE_CONTAINER_MEMORY_LIMIT },
          }
        : { type: VENDOR_CODE_TOOL_TYPE },
    );
  }
  return entries;
}

// OpenAI's `max_tool_calls` caps every built-in tool of one response. xAI documents
// no such field, so none is sent there and the caller must price an unbounded turn.
export function vendorMaxToolCalls(serverTools: VendorServerTools): number | undefined {
  if (serverTools.vendor !== 'OPENAI') {
    return undefined;
  }
  const { webSearch, codeExecution } = serverTools.spec;
  const total = (webSearch?.maxCalls ?? 0) + (codeExecution?.maxCalls ?? 0);
  return total > 0 ? total : undefined;
}

function toWebSearchTool(
  vendor: VendorServerToolVendor,
  search: VendorWebSearchSpec,
): VendorWebSearchTool {
  const tool: VendorWebSearchTool = { type: VENDOR_WEB_SEARCH_TOOL_TYPE };
  if (vendor === 'OPENAI' && search.contextSize !== undefined) {
    tool.search_context_size = search.contextSize;
  }
  const limit = vendor === 'OPENAI' ? OPENAI_WEB_SEARCH_MAX_DOMAINS : GROK_WEB_SEARCH_MAX_DOMAINS;
  const allowed = cleanDomains(search.allowedDomains, limit);
  const blocked = cleanDomains(search.blockedDomains, limit);
  if (vendor === 'OPENAI') {
    if (allowed.length > 0 || blocked.length > 0) {
      tool.filters = {
        ...(allowed.length > 0 ? { allowed_domains: allowed } : {}),
        ...(blocked.length > 0 ? { blocked_domains: blocked } : {}),
      };
    }
    return tool;
  }
  // xAI refuses both lists at once; the allow list is the stricter, so it wins.
  if (allowed.length > 0) {
    tool.filters = { allowed_domains: allowed };
  } else if (blocked.length > 0) {
    tool.filters = { excluded_domains: blocked };
  }
  return tool;
}

// Both vendors want a bare host: no scheme, no path.
function cleanDomains(domains: readonly string[] | undefined, limit: number): string[] {
  const seen = new Set<string>();
  for (const raw of domains ?? []) {
    const host = raw.trim().toLowerCase().replace(VENDOR_DOMAIN_SCHEME_PATTERN, '').split('/')[0];
    if (host !== undefined && host.length > 0) {
      seen.add(host);
    }
  }
  return [...seen].slice(0, limit);
}

// Counts the vendor's own tool calls and collects the pages it cited. Undefined when
// the reply used no vendor tool, so "not reported" is never a measured zero.
export function readVendorServerToolUsage(output: unknown): VendorServerToolUsage | undefined {
  let webSearchCalls = 0;
  let codeExecutionCalls = 0;
  const sources = new Map<string, VendorServerToolSource>();
  for (const entry of Array.isArray(output) ? output : []) {
    const item = asRecord(entry);
    if (item?.['type'] === VENDOR_WEB_SEARCH_CALL_ITEM) {
      webSearchCalls += 1;
    } else if (item?.['type'] === VENDOR_CODE_CALL_ITEM) {
      codeExecutionCalls += 1;
    } else if (item?.['type'] === 'message') {
      collectCitations(item['content'], sources);
    }
  }
  if (webSearchCalls === 0 && codeExecutionCalls === 0) {
    return undefined;
  }
  return {
    web_search_calls: webSearchCalls,
    code_execution_calls: codeExecutionCalls,
    sources: [...sources.values()],
  };
}

function collectCitations(content: unknown, sources: Map<string, VendorServerToolSource>): void {
  for (const entry of Array.isArray(content) ? content : []) {
    const annotations = asRecord(entry)?.['annotations'];
    for (const annotation of Array.isArray(annotations) ? annotations : []) {
      const citation = asRecord(annotation);
      const url = citation?.['url'];
      if (
        citation?.['type'] === VENDOR_URL_CITATION_TYPE &&
        typeof url === 'string' &&
        VENDOR_SOURCE_URL_PATTERN.test(url) &&
        !sources.has(url)
      ) {
        const title = citation['title'];
        sources.set(url, { url, title: typeof title === 'string' ? title : '' });
      }
    }
  }
}

// The `server_tool_usage` the translators put on a Chat Completions reply or usage chunk, read back from untyped
// JSON. Undefined when absent or malformed, so a bad shape never reads as a measured zero.
export function parseServerToolUsage(raw: unknown): VendorServerToolUsage | undefined {
  const record = asRecord(raw);
  if (record === undefined) {
    return undefined;
  }
  const searches = record['web_search_calls'];
  const runs = record['code_execution_calls'];
  if (typeof searches !== 'number' || typeof runs !== 'number') {
    return undefined;
  }
  const sources: VendorServerToolSource[] = [];
  for (const entry of Array.isArray(record['sources']) ? record['sources'] : []) {
    const source = asRecord(entry);
    const url = source?.['url'];
    if (typeof url === 'string') {
      const title = source?.['title'];
      sources.push({ url, title: typeof title === 'string' ? title : '' });
    }
  }
  return { web_search_calls: searches, code_execution_calls: runs, sources };
}
