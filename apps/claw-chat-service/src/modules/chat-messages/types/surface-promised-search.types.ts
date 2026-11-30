import type { ResearchMode } from '../../../common/enums/research-mode.enum';
import type { AssembledContext } from './context.types';
import type { LlmResponse } from './execution.types';

/** What one Compare or Consensus run knows when a lane only promised a search. */
export type SurfacePromisedSearchRun = {
  userId: string;
  threadId: string;
  /** What the user asked this run. */
  request: string;
  /** The run's research mode after the plan gate. Absent or NONE: the web is off. */
  researchMode: ResearchMode | undefined;
  /** The caller's bearer token for research-service; empty means no search can run. */
  userToken: string;
  providerId?: string | undefined;
  /** One search per query in a run: lanes that promise the same thing share its evidence. */
  searches: Map<string, Promise<string>>;
};

export type SurfacePromisedSearchRequest = {
  response: LlmResponse;
  /** The context the lane was answered from; the follow-up adds to it. */
  context: AssembledContext;
  run: SurfacePromisedSearchRun;
  /** The lane's own paid model call, as a new request. */
  again: (context: AssembledContext) => Promise<LlmResponse>;
};

/** Recorded on the lane that was answered after a promised search. */
export type PromisedSearchRecord = { query: string | null; searched: boolean };
