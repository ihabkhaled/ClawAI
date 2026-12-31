import { recordGet } from '../../../common/utilities';
import { PLUGIN_TAINT_METADATA_KEY } from '../constants/plugin-tools.constants';
import type { LlmResponse, MessageRoutedData } from '../types/execution.types';
import type { StoredContextMetadata } from '../types/message-citation.types';
import { VENDOR_TOOL_SOURCES_STORE_MAX } from '../../vendor-tools/constants/vendor-tool.constants';
import type { VendorToolReportInput } from '../../vendor-tools/types/vendor-tool.types';
import { buildVendorToolMetaPart } from '../../vendor-tools/utilities/vendor-tool-report.utility';
import {
  buildFastPathMetaPart,
  buildFileDeliveryMetaPart,
  buildPaygMetaPart,
  buildReRouteMetaPart,
  buildStoppedMetaPart,
  buildTokenUsageMetaPart,
  buildToolTranscriptMetaPart,
  buildTruncationMetaPart,
} from './answer-outcome-metadata.utility';
import { extractPersistedResearch } from './research-record.utility';
import { buildTurnIntentMetaPart } from './turn-intent.utility';

// The parts of an assistant message's metadata that join the response to its turn.

// What the user asked for versus what actually answered. With AUTO the
// two differ whenever the chain falls over, and the transcript only ever
// recorded the winner — so a reply that quietly came from the third
// provider was indistinguishable from one the router picked first.
export function buildProvenanceMetaPart(
  payload: MessageRoutedData,
  llmResponse: LlmResponse,
): Record<string, unknown> {
  return {
    sourceMessageId: payload.messageId,
    requestedRoutingMode: payload.routingMode,
    requestedProvider: payload.selectedProvider,
    requestedModel: payload.selectedModel,
    respondedProvider: llmResponse.provider,
    respondedModel: llmResponse.model,
  };
}

// How the call ran: re-route, fast path, usage, workflow, delivery, billing and tool turns.
export function buildExecutionDetailMetaPart(
  payload: MessageRoutedData,
  llmResponse: LlmResponse,
): Record<string, unknown> {
  return {
    ...buildReRouteMetaPart(llmResponse),
    ...buildFastPathMetaPart(llmResponse),
    ...buildTokenUsageMetaPart(llmResponse),
    ...buildWorkflowMetaPart(llmResponse, payload),
    ...buildTruncationMetaPart(llmResponse),
    ...buildStoppedMetaPart(llmResponse),
    ...buildFileDeliveryMetaPart(llmResponse),
    ...buildPaygMetaPart(llmResponse),
    ...buildFallbackMetaPart(llmResponse, payload),
    ...buildToolTranscriptMetaPart(llmResponse),
    ...buildVendorToolsMetaPart(llmResponse),
  };
}

// What the provider's own search, fetch and code tools did for this answer: counts and the pages it read. Those pages
// are text the user did not write, so the answer also raises the outside-text flag and the next turn starts tainted.
export function buildVendorToolsMetaPart(
  llmResponse: VendorToolReportInput,
): Record<string, unknown> {
  const part = buildVendorToolMetaPart(llmResponse, VENDOR_TOOL_SOURCES_STORE_MAX);
  return Object.keys(part).length === 0 ? {} : { ...part, [PLUGIN_TAINT_METADATA_KEY]: true };
}

// A substitute answered for the user's picked model, or a credit model was
// refused and an included one answered: the bubble says so. Also the turn's
// intent (ADR-218): `turnIntent` for observability, and `intentPickOverridden`
// when a chat model answered a TEXT turn instead of the picked generator.
function buildFallbackMetaPart(
  llmResponse: LlmResponse,
  payload: MessageRoutedData,
): Record<string, unknown> {
  return {
    ...buildTurnIntentMetaPart(payload.turnIntent),
    ...(llmResponse.pickedModelFallback === undefined
      ? {}
      : { pickedModelFallback: llmResponse.pickedModelFallback }),
    ...(llmResponse.creditFallback === undefined
      ? {}
      : { creditFallback: llmResponse.creditFallback }),
  };
}

// Phase 6 — persists workflow + search-first outcome on the assistant
// message so the FE can render the workflow badge after a page refresh
// without re-querying the routing service.
function buildWorkflowMetaPart(
  llmResponse: LlmResponse,
  payload: MessageRoutedData,
): Record<string, unknown> {
  const workflow = llmResponse.workflow ?? payload.selectedWorkflow ?? null;
  const workflowReason = llmResponse.workflowReason ?? payload.workflowReason ?? null;
  return workflow === null && llmResponse.searchFirst === undefined
    ? {}
    : {
        ...(workflow === null ? {} : { workflow }),
        ...(workflowReason === null ? {} : { workflowReason }),
        ...(llmResponse.searchFirst === undefined ? {} : { searchFirst: llmResponse.searchFirst }),
      };
}

export function buildContextMetaPart(
  contextMetadata: StoredContextMetadata | undefined,
): Record<string, unknown> {
  if (!contextMetadata) return {};
  const citations = contextMetadata.citations ?? [];
  return {
    memoryCount: contextMetadata.memoryCount,
    fileIds: contextMetadata.fileIds,
    ...(citations.length > 0 ? { citations } : {}),
    ...(contextMetadata.outsideTextUsed === true ? { [PLUGIN_TAINT_METADATA_KEY]: true } : {}),
  };
}

export function buildResearchMetaPart(
  latestUserMetadata: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  const persistedResearch = extractPersistedResearch(latestUserMetadata);
  return persistedResearch !== null ? { research: persistedResearch } : {};
}

export function buildDisplayNameMetaPart(
  latestUserMetadata: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  const value = recordGet(latestUserMetadata ?? null, 'modelDisplayName');
  return typeof value === 'string' && value.length > 0 ? { requestedModelDisplayName: value } : {};
}
