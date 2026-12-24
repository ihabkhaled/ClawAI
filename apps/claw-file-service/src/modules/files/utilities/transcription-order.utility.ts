import {
  GEMINI_DEDICATED_TRANSCRIPTION_MODEL,
  TRANSCRIPTION_EXTRA_ROW_PROVIDERS,
  TRANSCRIPTION_ORDER_DEFAULT,
  TRANSCRIPTION_ORDER_OPTIONS,
  TRANSCRIPTION_UNTIMED_PROVIDERS,
  TRANSCRIPTION_WORD_TIME_MODELS,
} from '../constants/transcription.constants';
import {
  type TranscriptionCapability,
  type TranscriptionRequestContext,
} from '../types/transcription.types';

function providersOf(order: string): string[] {
  return order.split('-').map((name) => name.toUpperCase());
}

/**
 * The providers of `file.stt.providerOrder`, first to last. A value that is not one of the allowed
 * orders (a stale or hand-edited row) gives the default order, never a partial list.
 */
export function transcriptionProviderOrder(order: string): string[] {
  return providersOf(
    TRANSCRIPTION_ORDER_OPTIONS.includes(order) ? order : TRANSCRIPTION_ORDER_DEFAULT,
  );
}

/**
 * Whether this model follows a written instruction (the second listening sends the draft as one).
 * The dedicated transcribers take audio only; the extra Gemini chat models take an instruction.
 */
export function isInstructionFollower(capability: TranscriptionCapability): boolean {
  return (
    TRANSCRIPTION_EXTRA_ROW_PROVIDERS.includes(capability.provider) &&
    !capability.model.toLowerCase().endsWith(GEMINI_DEDICATED_TRANSCRIPTION_MODEL)
  );
}

/** Whether this model returns a start and end for every word. */
export function givesWordTimes(capability: TranscriptionCapability): boolean {
  return TRANSCRIPTION_WORD_TIME_MODELS.includes(
    capability.model.toLowerCase().replace(/^models\//u, ''),
  );
}

/** Timed candidates first, the rest after them; each group keeps its order. Nothing is dropped. */
export function timedFirst(
  candidates: readonly TranscriptionCapability[],
  isTimed: (capability: TranscriptionCapability) => boolean,
): TranscriptionCapability[] {
  return [
    ...candidates.filter(isTimed),
    ...candidates.filter((capability) => !isTimed(capability)),
  ];
}

/**
 * The walk's order for a request that wants timed segments (a video track): a provider that gives
 * times goes first, one that gives none (OpenAI's gpt-transcribe) still follows, so a track is never
 * left without a transcript for want of a timed vendor. Every other request keeps the given order.
 * Highlights word times are ranked by the chunk manager, which also knows what is priced.
 */
export function rankForSegments(
  candidates: readonly TranscriptionCapability[],
  request: Pick<TranscriptionRequestContext, 'needsSegments'>,
): TranscriptionCapability[] {
  return request.needsSegments === true
    ? timedFirst(
        candidates,
        (capability) => !TRANSCRIPTION_UNTIMED_PROVIDERS.includes(capability.provider),
      )
    : [...candidates];
}
