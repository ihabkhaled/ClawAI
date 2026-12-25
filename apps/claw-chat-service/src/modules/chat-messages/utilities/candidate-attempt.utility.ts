import { MediaGenerationState } from '../enums/media-generation-state.enum';
import type { LlmResponse, MessageRoutedData } from '../types/execution.types';
import type { CandidateOutcome } from '../types/execution-outcome.types';
import type { AttemptRecord } from '../types/fallback-executor.types';
import type { SearchFirstOutcome } from '../types/search-first.types';

// What a candidate attempt and its answer are stamped with.

// Phase 5 — converts the existing CandidateOutcome union into the
// shared AttemptRecord shape so the FE drawer + (eventually) the
// RoutingDecision row can render a uniform per-attempt log.
export function buildAttemptRecord(
  candidate: { provider: string; model: string },
  index: number,
  startedAt: string,
  startMs: number,
  outcome: CandidateOutcome,
): AttemptRecord {
  const durationMs = Date.now() - startMs;
  if (outcome.kind === 'success') {
    return {
      attemptIndex: index,
      provider: candidate.provider,
      model: candidate.model,
      startedAt,
      durationMs,
      status: 'SUCCESS',
      qualityScore: null,
    };
  }
  return outcome.kind === 'reRoute'
    ? {
        attemptIndex: index,
        provider: candidate.provider,
        model: candidate.model,
        startedAt,
        durationMs,
        status: 'RE_ROUTE',
        qualityReasons: outcome.reasons,
        qualityScore: null,
      }
    : {
        attemptIndex: index,
        provider: candidate.provider,
        model: candidate.model,
        startedAt,
        durationMs,
        status: 'FAILURE',
        qualityScore: null,
        errorMessage: (outcome.error as Error | undefined)?.message ?? null,
      };
}

// Phase 6 — stamps workflow + search-first telemetry onto every
// successful response so the FE can show the workflow badge and the
// SEARCH_FIRST outcome banner without re-querying anything.
export function stampWorkflowMetadata(
  response: LlmResponse,
  payload: MessageRoutedData,
  searchOutcome: SearchFirstOutcome | null,
): LlmResponse {
  return {
    ...response,
    workflow: payload.selectedWorkflow ?? null,
    workflowReason: payload.workflowReason ?? null,
    ...(searchOutcome === null
      ? {}
      : {
          searchFirst: {
            applied: searchOutcome.applied,
            resultCount: searchOutcome.results.length,
            runId: searchOutcome.runId,
            warning: searchOutcome.warning,
          },
        }),
  };
}

export function addReRouteMetadata(
  response: LlmResponse,
  originalPayload: MessageRoutedData,
  originalScore: number,
  reRouteAttempts: number,
  reRouteReasons: string[],
): LlmResponse {
  return {
    ...response,
    reRouted: true,
    originalProvider: originalPayload.selectedProvider,
    originalModel: originalPayload.selectedModel,
    originalScore,
    reRouteAttempts,
    reRouteReasons,
  };
}

/** The tool loop made something: a short reply beside it is complete, and answering again would pay twice. */
export function hasMadeMedia(response: LlmResponse): boolean {
  return (
    response.mediaGenerations?.some((made) => made.status !== MediaGenerationState.FAILED) === true
  );
}

export function isGenerationResponse(response: LlmResponse): boolean {
  return (
    response.imageGenerationId !== undefined ||
    response.videoGenerationId !== undefined ||
    response.fileGenerationId !== undefined
  );
}
