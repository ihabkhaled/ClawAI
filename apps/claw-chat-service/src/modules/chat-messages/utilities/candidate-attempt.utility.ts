import { MEDIA_BESIDE_ANSWER_NOTE, MEDIA_STOPPED_TEXT } from '../constants/media-tools.constants';
import type { AssembledContext } from '../types/context.types';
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

/** The backup's context once the platform took the media: it writes the rest of the request only. */
export function besideMediaContext(context: AssembledContext): AssembledContext {
  const prompt = context.systemPrompt;
  return {
    ...context,
    // The platform took the media: a fast-path escalation must not hand tools to another model and pay twice.
    mediaToolsHandled: true,
    systemPrompt: prompt ? `${prompt}\n\n${MEDIA_BESIDE_ANSWER_NOTE}` : MEDIA_BESIDE_ANSWER_NOTE,
  };
}

/** A refusal or a Stop is the whole answer; anything else may have more asked of it than the media. */
export function takesTextBesideMedia(made: LlmResponse): boolean {
  return (
    made.planFeatureRefusal === undefined &&
    made.imageMaskRefusal === undefined &&
    made.content !== MEDIA_STOPPED_TEXT
  );
}

/** What the platform said about the media, then the model's text, with the cards. */
export function joinMediaAnswer(made: LlmResponse, text: LlmResponse): LlmResponse {
  return {
    ...text,
    content: [made.content, text.content].filter((part) => part.trim() !== '').join('\n\n'),
    ...(made.mediaGenerations === undefined ? {} : { mediaGenerations: made.mediaGenerations }),
  };
}
