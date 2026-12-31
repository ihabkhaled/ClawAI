import type { DeepResearchJobOrigin } from '../enums/deep-research.enum';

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

/** The same for a job of a newer price rule, sent as `research.deep_job.priced_sources_ready`. */
export interface DeepResearchPricedSourcesReadyPayload extends DeepResearchSourcesReadyPayload {
  pricePolicyVersion: number;
}
