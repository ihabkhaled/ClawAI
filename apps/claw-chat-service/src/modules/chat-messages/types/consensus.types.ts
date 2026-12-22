import { type ConsensusConfidenceLevel } from '../../../common/enums/consensus-confidence.enum';

export type { ConsensusConfidenceLevel };

export type ConsensusModelBreakdown = {
  provider: string;
  model: string;
  contentLength: number;
  status: 'completed' | 'failed' | 'timeout';
};

export type ConsensusAnalysis = {
  agreementScore: number;
  agreements: string[];
  disagreements: string[];
  contradictions: string[];
  confidenceLevel: ConsensusConfidenceLevel;
  synthesisRationale: string;
};

export type ConsensusSynthesisResult = {
  finalAnswer: string;
  analysis: ConsensusAnalysis;
  modelBreakdown: ConsensusModelBreakdown[];
};

export type ConsensusResponse = {
  messageId: string;
  threadId: string;
  /** True when the send picked Deep research: the job started, the models answer when its sources are ready. */
  deepResearch?: boolean;
  prompt: string;
  /** True when the send asked for a file itself (ADR-315): the reply is in the thread, no model ran. */
  fileAnswer?: boolean;
};

export type OllamaGenerateRequest = {
  model: string;
  prompt: string;
  stream: boolean;
  think?: boolean;
  options?: {
    temperature?: number;
    num_predict?: number;
  };
};

export type OllamaGenerateResponse = {
  response: string;
  thinking?: string;
  done: boolean;
  promptEvalCount?: number;
  evalCount?: number;
};
