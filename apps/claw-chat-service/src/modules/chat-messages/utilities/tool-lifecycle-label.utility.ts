import { OllamaToolPhase } from '../../../common/enums';
import { TOOL_WEB_FETCH, TOOL_WEB_SEARCH } from '../constants/ollama-cloud-tools.constants';

// Words shown to the user while an Ollama Cloud tool call runs.

export function buildToolLifecycleLabel(
  toolName: string,
  toolArgs: Record<string, unknown>,
  phase: OllamaToolPhase,
): string {
  const started = phase === OllamaToolPhase.STARTED;
  if (toolName === TOOL_WEB_SEARCH) {
    return started ? 'Searching the web' : 'Web search complete';
  }
  if (toolName === TOOL_WEB_FETCH) {
    return started ? buildWebFetchLabel(toolArgs) : 'Page fetched';
  }
  return started ? `Running tool ${toolName}` : `Tool ${toolName} complete`;
}

export function buildToolLifecycleDescription(
  toolName: string,
  toolArgs: Record<string, unknown>,
): string | undefined {
  if (toolName === TOOL_WEB_SEARCH && typeof toolArgs.query === 'string') {
    return `Query: ${toolArgs.query.slice(0, 120)}`;
  }
  return toolName === TOOL_WEB_FETCH && typeof toolArgs.url === 'string'
    ? `URL: ${toolArgs.url.slice(0, 200)}`
    : undefined;
}

export function buildWebFetchLabel(toolArgs: Record<string, unknown>): string {
  const url = typeof toolArgs.url === 'string' ? toolArgs.url : '';
  return url.length === 0 ? 'Fetching page' : `Fetching ${url.slice(0, 80)}`;
}
