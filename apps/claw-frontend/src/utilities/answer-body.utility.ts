import type { AnswerBodyView, AnswerLane } from '@/types/answer-body.types';
import type { ResearchTranscript } from '@/types/research-transcript.types';
import { readDeliveredFileIds } from '@/utilities/delivered-files.utility';
import { readMediaGenerations } from '@/utilities/media-generation.utility';
import { citationsOfMessage } from '@/utilities/message-citation.utility';
import { readQuestionSet } from '@/utilities/question-set.utility';
import { readVendorToolTranscript } from '@/utilities/vendor-tool-sources.utility';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The pages behind an answer: our own research first, else what the provider's own search tool cited
 * (never both, the provider does not search again when our own search already ran).
 */
export function readAnswerSources(
  metadata: Record<string, unknown> | null,
): ResearchTranscript | null {
  const own = metadata?.['researchTranscript'];
  if (isRecord(own) && Array.isArray(own['sources'])) {
    return own as ResearchTranscript;
  }
  return readVendorToolTranscript(metadata);
}

/**
 * Everything an answer shows besides its text. The one place the web reads it: the stored block list
 * of the rich-answers contract replaces the body of this function, not its callers.
 */
export function readAnswerBodyView(metadata: unknown): AnswerBodyView {
  const record = isRecord(metadata) ? metadata : null;
  return {
    citations: citationsOfMessage(record),
    deliveredFileIds: readDeliveredFileIds(record),
    mediaGenerations: readMediaGenerations(record),
    questions: readQuestionSet(record),
    sources: readAnswerSources(record),
  };
}

/** One Compare lane's metadata: its stored message, with the media the lane result already carries. */
export function laneAnswerMetadata(lane: AnswerLane): Record<string, unknown> | null {
  const stored = lane.message?.metadata;
  const metadata = isRecord(stored) ? stored : null;
  return lane.mediaGenerations === undefined
    ? metadata
    : { ...metadata, mediaGenerations: lane.mediaGenerations };
}
