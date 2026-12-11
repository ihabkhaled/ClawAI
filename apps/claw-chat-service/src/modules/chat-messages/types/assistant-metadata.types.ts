import type { ContextSaveRecord } from './context-save.types';
import type {
  LlmResponse,
  MessageRoutedData,
  RouteRoadmap,
  StoredProgressSummaryStep,
} from './execution.types';
import type { StoredContextMetadata } from './message-citation.types';

export type AssistantMetadataInput = {
  payload: MessageRoutedData;
  llmResponse: LlmResponse;
  contextMetadata?: StoredContextMetadata;
  latestUserMetadata?: Record<string, unknown> | null;
  hasVisibleContent: boolean;
  routeRoadmap: RouteRoadmap;
  progressSummary: StoredProgressSummaryStep[];
  contextSave?: ContextSaveRecord;
};
