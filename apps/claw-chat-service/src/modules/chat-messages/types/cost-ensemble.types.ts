export type CostTier = 'single' | 'duo' | 'trio';

export type CostClassification = {
  tier: CostTier;
  complexity: number;
  risk: number;
  ambiguity: number;
  reasoning: string;
};

export type EnsembleCandidate = {
  model: string;
  response: string;
  latencyMs: number;
};

export type CostEnsembleResponse = {
  messageId: string;
  threadId: string;
  /** True when the send picked Deep research: the job started, the models answer when its sources are ready. */
  deepResearch?: boolean;
  /** True when the send asked for a file: it was answered once and no lab step ran. */
  fileAnswer?: boolean;
};

export type RawClassification = {
  complexity: number;
  risk: number;
  ambiguity: number;
  reasoning: string;
};
