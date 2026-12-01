import type { ResearchMode } from '../../../common/enums/research-mode.enum';
import type { ChatContextBundle } from '../types/chat-context-gateway.types';
import type { LlmResponse } from '../types/execution.types';
import type { ResearchOrchestrationInput } from '../types/research-enricher.types';
import type { ResearchTranscript } from '../types/research-transcript.types';
import type { SurfacePromisedSearchRun } from '../types/surface-promised-search.types';
import { resolveContextTurnText } from './attachment-only-turn.utility';

/** The shared state of one run's promised searches: who asked, what, and with which research settings. */
export function searchRunFor(
  userId: string,
  threadId: string,
  request: string,
  research: {
    researchMode: ResearchMode | undefined;
    userToken: string | undefined;
    providerId: string | undefined;
    /** The run's stored source list (`enrichForOrchestration`), which a follow-up's sources join. */
    transcript?: ResearchTranscript | null | undefined;
  },
): SurfacePromisedSearchRun {
  return {
    userId,
    threadId,
    request,
    researchMode: research.researchMode,
    userToken: research.userToken ?? '',
    providerId: research.providerId,
    transcript: research.transcript,
    searches: new Map(),
    budget: { searches: 0, followUps: 0 },
  };
}

/**
 * A lab run's bundle with its ONE evidence workspace (ADR-244): every answering call of the run shares its searches
 * and limits. `research` is what the run's first research was asked with. An attachment-only send's request IS the
 * attachment (rule 42 §18), spelled out once here for every stage and never stored.
 */
export function withRunWorkspace(
  built: ChatContextBundle,
  userId: string,
  research: ResearchOrchestrationInput & { transcript: ResearchTranscript | null },
): { bundle: ChatContextBundle; request: string } {
  const request = resolveContextTurnText(research.query, built.context);
  const searchRun = searchRunFor(userId, research.threadId, request, {
    researchMode: research.mode,
    userToken: research.userToken,
    providerId: research.providerId,
    transcript: research.transcript,
  });
  return { bundle: { ...built, searchRun }, request };
}

/** What a lane records about a search it only promised, when it did. */
export function promisedSearchPart(response: LlmResponse): Pick<LlmResponse, 'promisedSearch'> {
  return response.promisedSearch === undefined ? {} : { promisedSearch: response.promisedSearch };
}
