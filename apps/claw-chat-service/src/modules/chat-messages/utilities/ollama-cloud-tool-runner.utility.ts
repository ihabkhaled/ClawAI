import { Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';
import { BusinessException } from '../../../common/errors';
import { httpRequest } from '../../../common/utilities';
import { OLLAMA_TOOL_RESULT_MAX_CHARS } from '../constants/agentic-loop.constants';
import {
  OLLAMA_CLOUD_TOOL_DEFINITIONS,
  RESEARCH_TOOL_SEARCH_DEFAULT_MAX_RESULTS,
  TOOL_WEB_FETCH,
  TOOL_WEB_SEARCH,
} from '../constants/ollama-cloud-tools.constants';
import type {
  ExecuteOllamaCloudToolCallOptions,
  ExecuteResearchWebFetchOptions,
  ExecuteResearchWebSearchOptions,
  OllamaCloudToolCall,
} from '../types/ollama-cloud-tool.types';
import {
  describeGatewayProviders,
  gatewaySearchForUser,
  gatewayToolFetch,
  isNoProviderConfigured,
} from './research-gateway.utility';
import {
  fenceHostedWebToolResult,
  fenceWebFetchToolResult,
  fenceWebSearchToolResult,
} from './web-tool-result-fence.utility';

export { OLLAMA_CLOUD_TOOL_DEFINITIONS };

const logger = new Logger('OllamaCloudToolRunner');

// Dispatches a single Ollama Cloud tool_call to its matching endpoint
// (web_search or web_fetch) and returns the result as untrusted
// `web_source` fences (research engine B1), within
// OLLAMA_TOOL_RESULT_MAX_CHARS so the next chat turn's context stays bounded.
//
// Throws BusinessException with code OLLAMA_TOOL_CALL_FAILED on:
//   - unknown tool name
//   - missing required argument
//   - non-2xx response from Ollama
export async function executeOllamaCloudToolCall(
  call: OllamaCloudToolCall,
  options: ExecuteOllamaCloudToolCallOptions,
): Promise<string> {
  const toolName = call.function.name;
  const args = call.function.arguments;
  logger.debug(`executeOllamaCloudToolCall: tool=${toolName}`);

  const endpointPath = resolveEndpointPath(toolName);
  const payload = buildPayload(toolName, args);
  const url = `${stripTrailingSlash(options.baseUrl)}/${endpointPath}`;
  // A Stop that beat this call to the network: nothing is sent, and no usage is counted for a request that never left.
  throwIfToolStopped(options.signal, toolName);

  try {
    await options.onDispatch?.();
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'unknown';
    logger.warn(`executeOllamaCloudToolCall: tool=${toolName} accounting failed - ${message}`);
  }

  let response: Awaited<ReturnType<typeof httpRequest<unknown>>>;
  try {
    response = await httpRequest<unknown>({
      url,
      // The connector base URL is admin-configured, so it is on no static
      // list. Declared from the BASE url the endpoint path was appended to —
      // declaring the finished url would check nothing.
      allowedHosts: declaredHost(options.baseUrl),
      method: 'POST',
      headers: { Authorization: `Bearer ${options.apiKey}` },
      body: payload,
      timeoutMs: options.timeoutMs,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'unknown';
    logger.error(`executeOllamaCloudToolCall: tool=${toolName} fetch failed — ${message}`);
    throw new BusinessException(
      `Ollama tool call ${toolName} failed: ${message}`,
      'OLLAMA_TOOL_CALL_FAILED',
    );
  }

  if (!response.ok) {
    const detail = safeShortify(response.data);
    logger.error(
      `executeOllamaCloudToolCall: tool=${toolName} returned status=${String(response.status)} body=${detail}`,
    );
    throw new BusinessException(
      `Ollama tool call ${toolName} returned status ${String(response.status)}`,
      'OLLAMA_TOOL_CALL_FAILED',
    );
  }

  const serialized = stringifyResult(response.data);
  logger.log(
    `executeOllamaCloudToolCall: tool=${toolName} ok — resultChars=${String(serialized.length)}`,
  );
  // Web content, so it is fenced as untrusted data; the requested URL names a fetched page.
  const requestedUrl = typeof payload.url === 'string' ? payload.url : '';
  return truncateResult(fenceHostedWebToolResult(response.data, serialized, requestedUrl));
}

// The `web_fetch` tool, read through research-service instead of Ollama Cloud's
// hosted fetch, so domain policy, robots.txt, the escalation tiers (Crawl4AI,
// FlareSolverr, Firecrawl when enabled) and the SSRF checks apply (ADR-121,
// rule 50). Same result contract as the hosted call (the page in a `web_source` fence);
// throws OLLAMA_TOOL_CALL_FAILED when the page is refused or cannot be read,
// and never falls back to the hosted fetch, which would bypass robots.txt.
export async function executeResearchWebFetch(
  call: OllamaCloudToolCall,
  options: ExecuteResearchWebFetchOptions,
): Promise<string> {
  const { url } = buildPayload(TOOL_WEB_FETCH, call.function.arguments) as { url: string };
  throwIfToolStopped(options.signal, TOOL_WEB_FETCH);
  try {
    await options.onDispatch?.();
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'unknown';
    logger.warn(`executeResearchWebFetch: accounting failed - ${message}`);
  }
  const outcome = await gatewayToolFetch(
    {
      userId: options.userId,
      url,
      timeoutMs: options.timeoutMs,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    },
    options.researchServiceUrl,
  );
  // The page of a Stop is thrown away: the model is not asked again.
  throwIfToolStopped(options.signal, TOOL_WEB_FETCH);
  if (!outcome.ok) {
    logger.warn(`executeResearchWebFetch: refused or failed status=${String(outcome.status)}`);
    throw new BusinessException(
      `web_fetch could not read the page (status ${String(outcome.status)}): ${outcome.message}`.trim(),
      'OLLAMA_TOOL_CALL_FAILED',
    );
  }
  const fenced = fenceWebFetchToolResult({
    url: outcome.view.url.length > 0 ? outcome.view.url : url,
    title: outcome.view.title,
    content: outcome.view.content,
    links: outcome.view.links,
    ...(outcome.view.archivedAt === null ? {} : { archivedAt: outcome.view.archivedAt }),
  });
  logger.log(
    `executeResearchWebFetch: ok servedBy=${outcome.view.servedBy ?? 'unknown'} resultChars=${String(fenced.length)}`,
  );
  return truncateResult(fenced);
}

// The `web_search` tool, answered by the platform's CONFIGURED search providers through
// the research gateway (AUTO: every enabled provider in parallel, ADR-212) instead of
// Ollama Cloud's hosted search. The hosted call stays as a fallback for exactly two cases:
// research-service is down, or it has no search provider to run. An empty answer from
// working providers is an answer, not a reason to search somewhere else.
//
// Metering: research-service records one unit per provider call itself, so `onDispatch`
// (chat's own WEB_SEARCH unit) runs only when the hosted fallback answers instead.
//
// Same result contract as the hosted call: one untrusted `web_source` fence per hit
// (research engine B1), with the providers that searched named in the header line.
export async function executeResearchWebSearch(
  call: OllamaCloudToolCall,
  options: ExecuteResearchWebSearchOptions,
): Promise<string> {
  const payload = buildPayload(TOOL_WEB_SEARCH, call.function.arguments) as {
    query: string;
    max_results?: number;
  };
  // A Stop that beat this search to the network: research-service is not asked, and no search is counted.
  throwIfToolStopped(options.hosted.signal, TOOL_WEB_SEARCH);
  const outcome = await gatewaySearchForUser({
    userId: options.userId,
    query: payload.query,
    maxResults: payload.max_results ?? RESEARCH_TOOL_SEARCH_DEFAULT_MAX_RESULTS,
    ...(options.hosted.signal === undefined ? {} : { signal: options.hosted.signal }),
  });
  // A Stop that arrived while the gateway searched: its answer is thrown away and no hosted search follows it.
  throwIfToolStopped(options.hosted.signal, TOOL_WEB_SEARCH);
  if (!outcome.ok || isNoProviderConfigured(outcome)) {
    logger.warn(
      `executeResearchWebSearch: gateway unavailable (${outcome.failure ?? 'no provider'}) - using the hosted search`,
    );
    // Usage is recorded exactly once per search (rule 28). On the research path
    // research-service records its own provider calls, so chat records nothing there;
    // only the hosted call, which research-service never saw, is recorded here.
    return executeOllamaCloudToolCall(call, { ...options.hosted, onDispatch: options.onDispatch });
  }
  const providers = describeGatewayProviders(outcome.providers);
  const fenced = fenceWebSearchToolResult({
    hits: outcome.entries.map((entry) => ({
      title: entry.title ?? entry.url,
      url: entry.url,
      content: entry.snippet ?? '',
      ...(entry.providers !== undefined && entry.providers.length > 0
        ? { foundBy: entry.providers }
        : {}),
    })),
    providers,
    ...(outcome.mode === undefined ? {} : { mode: outcome.mode }),
  });
  logger.log(
    `executeResearchWebSearch: ok providers=${String(providers.length)} results=${String(outcome.entries.length)} resultChars=${String(fenced.length)}`,
  );
  return truncateResult(fenced);
}

/** Ends a web tool call the turn's Stop reached: the error is the tool's result, so the model is never asked again. */
export function throwIfToolStopped(signal: AbortSignal | undefined, toolName: string): void {
  if (signal?.aborted === true) {
    throw new BusinessException(`Ollama tool call ${toolName} stopped`, 'OLLAMA_TOOL_CALL_FAILED');
  }
}

// Hard-truncates a stringified tool result to OLLAMA_TOOL_RESULT_MAX_CHARS.
// Public for test coverage of the truncation contract.
export function truncateResult(text: string): string {
  return text.length <= OLLAMA_TOOL_RESULT_MAX_CHARS
    ? text
    : `${text.slice(0, OLLAMA_TOOL_RESULT_MAX_CHARS)}\n[truncated: result exceeded ${String(OLLAMA_TOOL_RESULT_MAX_CHARS)} chars]`;
}

function resolveEndpointPath(toolName: string): string {
  if (toolName === TOOL_WEB_SEARCH) {
    return 'web_search';
  }
  if (toolName === TOOL_WEB_FETCH) {
    return 'web_fetch';
  }
  throw new BusinessException(
    `Ollama tool call has unknown tool name: ${toolName}`,
    'OLLAMA_TOOL_CALL_FAILED',
  );
}

function buildPayload(toolName: string, args: Record<string, unknown>): Record<string, unknown> {
  if (toolName === TOOL_WEB_SEARCH) {
    const query = readStringArg(args, 'query');
    if (query === null) {
      throw new BusinessException(
        'Ollama web_search call missing required "query" argument',
        'OLLAMA_TOOL_CALL_FAILED',
      );
    }
    const maxResults = readNumberArg(args, 'max_results');
    return maxResults === null ? { query } : { query, max_results: maxResults };
  }
  // web_fetch
  const url = readStringArg(args, 'url');
  if (url === null) {
    throw new BusinessException(
      'Ollama web_fetch call missing required "url" argument',
      'OLLAMA_TOOL_CALL_FAILED',
    );
  }
  if (!/^https?:\/\//i.test(url)) {
    throw new BusinessException(
      `Ollama web_fetch call URL must start with http:// or https:// — got "${url}"`,
      'OLLAMA_TOOL_CALL_FAILED',
    );
  }
  return { url };
}

function readArg(args: Record<string, unknown>, key: string): unknown {
  return new Map(Object.entries(args)).get(key);
}

function readStringArg(args: Record<string, unknown>, key: string): string | null {
  const value = readArg(args, key);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readNumberArg(args: Record<string, unknown>, key: string): number | null {
  const value = readArg(args, key);
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (typeof value === 'string' && value.length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return Math.trunc(parsed);
    }
  }
  return null;
}

function stringifyResult(data: unknown): string {
  if (typeof data === 'string') {
    return data;
  }
  try {
    return JSON.stringify(data);
  } catch {
    return String(data);
  }
}

function safeShortify(data: unknown): string {
  try {
    const serialized = typeof data === 'string' ? data : JSON.stringify(data);
    return serialized.slice(0, 200);
  } catch {
    return '[unstringifiable error body]';
  }
}

function stripTrailingSlash(value: string): string {
  return value.endsWith('/') ? value.slice(0, -1) : value;
}
