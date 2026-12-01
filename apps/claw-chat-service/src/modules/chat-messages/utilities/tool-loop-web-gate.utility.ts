/**
 * The code between a model's web tool call in a tool loop and the web (ADR-244 amendment, 2026-12-01). The loop ran
 * any `web_search` a model made, with the query as written: a crawled page could make it send a memory to a search
 * provider, and could make it search without end (up to 50 turns, any number of calls each). Now the same vetting as
 * every other model-written query applies, and each answer has a fixed number of calls.
 */
import { BusinessException } from '../../../common/errors';
import {
  MODEL_TOOL_LIMIT_MESSAGE,
  MODEL_TOOL_MAX_WEB_FETCHES_PER_ANSWER,
  MODEL_TOOL_MAX_WEB_SEARCHES_PER_ANSWER,
  MODEL_TOOL_SEARCH_REFUSED_MESSAGE,
} from '../constants/model-research.constants';
import { TOOL_WEB_SEARCH } from '../constants/ollama-cloud-tools.constants';
import type { OllamaCloudToolCall } from '../types/ollama-cloud-tool.types';
import type { ToolLoopWebGate } from '../types/model-research.types';
import { vettedRequestQuery } from './model-research-request.utility';

function refuse(message: string): never {
  throw new BusinessException(message, 'OLLAMA_TOOL_CALL_FAILED');
}

/** Takes one call from the answer's allowance. Synchronous, so calls of one turn cannot pass the limit together. */
function takeAllowance(toolName: string, gate: ToolLoopWebGate): void {
  const isSearch = toolName === TOOL_WEB_SEARCH;
  const used = isSearch ? gate.budget.searches : gate.budget.fetches;
  const limit = isSearch
    ? MODEL_TOOL_MAX_WEB_SEARCHES_PER_ANSWER
    : MODEL_TOOL_MAX_WEB_FETCHES_PER_ANSWER;
  if (used >= limit) {
    refuse(MODEL_TOOL_LIMIT_MESSAGE);
  }
  if (isSearch) {
    gate.budget.searches += 1;
  } else {
    gate.budget.fetches += 1;
  }
}

/** The call that may run, with a search query vetted; throws the tool result of a refused one. */
export function admitToolLoopWebCall(
  call: OllamaCloudToolCall,
  gate: ToolLoopWebGate,
): OllamaCloudToolCall {
  const toolName = call.function.name;
  takeAllowance(toolName, gate);
  const query: unknown = call.function.arguments['query'];
  if (toolName !== TOOL_WEB_SEARCH || typeof query !== 'string' || query.length === 0) {
    return call;
  }
  const typed = [...(gate.context.threadMessages ?? [])]
    .reverse()
    .find((message) => message.role === 'USER');
  const vetted = vettedRequestQuery(
    query,
    typed?.content ?? '',
    gate.context,
    {},
    gate.toolSources,
  );
  if (vetted === null) {
    refuse(MODEL_TOOL_SEARCH_REFUSED_MESSAGE);
  }
  return {
    ...call,
    function: { ...call.function, arguments: { ...call.function.arguments, query: vetted } },
  };
}
