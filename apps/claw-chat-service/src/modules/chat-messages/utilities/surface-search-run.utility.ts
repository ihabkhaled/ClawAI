import type { ResearchMode } from '../../../common/enums/research-mode.enum';
import type { LlmResponse } from '../types/execution.types';
import type { SurfacePromisedSearchRun } from '../types/surface-promised-search.types';

/** The shared state of one run's promised searches: who asked, what, and with which research settings. */
export function searchRunFor(
  userId: string,
  threadId: string,
  request: string,
  research: {
    researchMode: ResearchMode | undefined;
    userToken: string | undefined;
    providerId: string | undefined;
  },
): SurfacePromisedSearchRun {
  return {
    userId,
    threadId,
    request,
    researchMode: research.researchMode,
    userToken: research.userToken ?? '',
    providerId: research.providerId,
    searches: new Map(),
  };
}

/** What a lane records about a search it only promised, when it did. */
export function promisedSearchPart(response: LlmResponse): Pick<LlmResponse, 'promisedSearch'> {
  return response.promisedSearch === undefined ? {} : { promisedSearch: response.promisedSearch };
}
