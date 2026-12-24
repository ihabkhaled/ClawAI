import {
  OPENAI_JSON_ONLY_TRANSCRIPTION_MODELS,
  OPENAI_RESPONSE_FORMAT_JSON,
  OPENAI_RESPONSE_FORMAT_VERBOSE_JSON,
  OPENAI_TRANSCRIPTION_PLAIN_MODEL,
} from '../constants/transcription.constants';

/**
 * The one OpenAI transcription model: gpt-transcribe. whisper-1 and the gpt-4o transcribers close
 * 2027-02-26 and are not called; gpt-transcribe gives no times, so a timed request skips OpenAI
 * (`canServeRequest`).
 */
export function openAiTranscriptionModel(): string {
  return OPENAI_TRANSCRIPTION_PLAIN_MODEL;
}

/** `json` for the gpt-4o transcription models (they reject verbose_json), else `verbose_json`. */
export function openAiResponseFormat(model: string): string {
  return OPENAI_JSON_ONLY_TRANSCRIPTION_MODELS.includes(model)
    ? OPENAI_RESPONSE_FORMAT_JSON
    : OPENAI_RESPONSE_FORMAT_VERBOSE_JSON;
}
