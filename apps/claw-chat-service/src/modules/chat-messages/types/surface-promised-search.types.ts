import type { ResearchMode } from '../../../common/enums/research-mode.enum';
import type { AssembledContext } from './context.types';
import type { LlmResponse } from './execution.types';
import type { ModelResearchBudget } from './model-research.types';
import type { ResearchTranscript } from './research-transcript.types';

/** What one run (Compare, Consensus, Escalation, a lab) knows when a model asks for the web: its shared workspace. */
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
  /** The run's stored source list. A follow-up's sources are added to it, so their place is their number. */
  transcript?: ResearchTranscript | null | undefined;
  /** The highest number given to a follow-up's sources, so two follow-ups never share one. */
  lastSourceNumber?: number | undefined;
  /** One search per query in a run: lanes that ask the same thing share its evidence. */
  searches: Map<string, Promise<string>>;
  /** What the run's models have already spent: searches and extra model calls (ADR-244). */
  budget: ModelResearchBudget;
};

export type SurfacePromisedSearchRequest = {
  response: LlmResponse;
  /** The context the lane was answered from; the follow-up adds to it. */
  context: AssembledContext;
  run: SurfacePromisedSearchRun;
  /** The lane's own paid model call, as a new request. */
  again: (context: AssembledContext) => Promise<LlmResponse>;
};

/** The second call's context, and whether a search ran for it. */
export type PromisedSearchFollowUp = { context: AssembledContext; searched: boolean };

/** Recorded on the lane that was answered after a promised search. */
export type PromisedSearchRecord = { query: string | null; searched: boolean };
