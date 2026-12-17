import type { DeepResearchBillingKind, DeepResearchJobOrigin } from '../enums/deep-research.enum';

/**
 * A job's sources and notes are saved and its report can be written. Ids only: the topic, the
 * queries and the page text are read from research-service, never put on the bus.
 */
export interface DeepResearchSourcesReadyPayload {
  jobId: string;
  ownerId: string;
  correlationId: string;
  origin: DeepResearchJobOrigin;
  threadId: string | null;
  assistantMessageId: string | null;
  readyAt: string;
}

/** A job ended, whatever the outcome. Counters and ids only. */
export interface DeepResearchJobFinishedPayload {
  jobId: string;
  ownerId: string;
  correlationId: string;
  status: string;
  stopReason: string | null;
  billing: DeepResearchBillingKind;
  pagesRead: number;
  sources: number;
  finishedAt: string;
}
