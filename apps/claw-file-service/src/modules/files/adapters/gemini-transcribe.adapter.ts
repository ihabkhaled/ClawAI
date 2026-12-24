import { Logger } from '@nestjs/common';
import { declaredHost, httpPost, pinnedAxiosConfig } from '@claw/shared-utilities';
import {
  GEMINI_INTERACTIONS_PATH,
  GEMINI_TRANSCRIBE_AUDIO_INPUT_TYPE,
  GEMINI_TRANSCRIBE_GRANULARITY_WORD,
  GEMINI_TRANSCRIBE_MODE_VERBATIM,
  TRANSCRIPTION_PROVIDER_TIMEOUT_MS,
} from '../constants/transcription.constants';
import { transcriptionResolution } from '../constants/transcription-outbound.constants';
import {
  type GeminiTranscribeResponse,
  type TranscriptionProviderResult,
} from '../types/transcription.types';
import { toGeminiNativeBaseUrl } from '../utilities/transcription-format.utility';
import { readGeminiTranscribe, segmentsFromWords } from '../utilities/transcript-words.utility';

const logger = new Logger('GeminiTranscribeAdapter');

/**
 * Transcribes audio with `gemini-transcribe-1` on Gemini's Interactions API, verbatim, asking for the
 * time of every word. The bytes go inline (they were scanned before they reached this call).
 *
 * The answer carries the transcript and one `word_info` per word; the words are returned as `words`
 * and grouped into `segments`. The instruction and the background hints are not sent: this model has
 * no instruction field in the request. Gemini reports no usage field this service has verified, so
 * `usage` is left absent and the meter settles on the reserved estimate rather than on $0.
 * An answer with no text is returned as '' and the manager's own empty check handles it.
 * Never logs transcript text.
 */
export const transcribeWithGeminiTranscribe = async (
  baseUrl: string,
  apiKey: string,
  base64: string,
  mimeType: string,
  model: string,
  signal?: AbortSignal,
  timeoutMs: number = TRANSCRIPTION_PROVIDER_TIMEOUT_MS,
): Promise<TranscriptionProviderResult> => {
  const nativeBase = toGeminiNativeBaseUrl(baseUrl);
  const url = `${nativeBase}${GEMINI_INTERACTIONS_PATH}`;
  logger.debug(`transcribeWithGeminiTranscribe: model=${model} mimeType=${mimeType}`);

  const body = {
    model,
    input: [{ type: GEMINI_TRANSCRIBE_AUDIO_INPUT_TYPE, data: base64, mime_type: mimeType }],
    generation_config: {
      transcription_config: {
        mode: {
          type: GEMINI_TRANSCRIBE_MODE_VERBATIM,
          timestamp_granularities: [GEMINI_TRANSCRIBE_GRANULARITY_WORD],
        },
      },
    },
  };

  const pin = await pinnedAxiosConfig(url, transcriptionResolution);
  const response = await httpPost<GeminiTranscribeResponse>(
    url,
    body,
    {
      headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
      timeout: timeoutMs,
      signal,
      ...pin,
    },
    declaredHost(nativeBase),
  );

  const { text, words, language } = readGeminiTranscribe(response);
  logger.debug(
    `transcribeWithGeminiTranscribe: model=${model} received ${String(text.length)} characters, ${String(words.length)} words, status=${response.status ?? 'none'}`,
  );
  const segments = segmentsFromWords(words);
  return {
    text,
    ...(words.length > 0 ? { words } : {}),
    ...(segments.length > 0 ? { segments } : {}),
    ...(language === null ? {} : { language }),
  };
};
