import { Logger } from '@nestjs/common';
import { declaredHost, httpPost, pinnedAxiosConfig } from '@claw/shared-utilities';
import {
  SPEECH_GRANULARITY_SEGMENT,
  SPEECH_GRANULARITY_WORD,
  SPEECH_TIMESTAMP_GRANULARITY_FIELD,
  TRANSCRIPTION_PROVIDER_TIMEOUT_MS,
} from '../constants/transcription.constants';
import { transcriptionResolution } from '../constants/transcription-outbound.constants';
import {
  type OpenAiSpeechHints,
  type OpenAiTranscriptionResponse,
  type TranscriptionProviderResult,
} from '../types/transcription.types';
import { wordsFromOpenAi } from '../utilities/transcript-words.utility';
import { openAiResponseFormat } from '../utilities/transcription-model.utility';
import {
  audioFilenameForMimeType,
  normalizeBaseUrl,
} from '../utilities/transcription-format.utility';

const logger = new Logger('OpenAiTranscriptionAdapter');

/**
 * Transcribes audio with an OpenAI-compatible `/audio/transcriptions` (OpenAI, Groq, the local container).
 * With `hints.wordTimes` it also asks for word and segment times (Groq's `timestamp_granularities[]`);
 * the words come back as `words` only when the provider sent them.
 *
 * `model` is a parameter rather than a constant so the signature matches every
 * other adapter, but note what the caller passes: an OPENAI_TRANSCRIPTION_*_MODEL
 * constant, not the routed modelKey. The connector snapshot only ever lists CHAT
 * deployments, and sending one of those to this endpoint is a 400.
 *
 * whisper-1 gets `verbose_json`: it reports no token usage, and `duration`
 * (seconds of input audio) plus `segments` come back with it. gpt-4o-*-transcribe
 * accepts only `json`/`text`, so it returns neither: `durationSeconds` is then
 * undefined and the caller's locally probed seconds (the hold) are what PAYG
 * settles on (rule 37 item 17). There is no output-token parameter on this
 * endpoint, so the hold's ceiling has nowhere to land.
 */
export const transcribeWithOpenAi = async (
  baseUrl: string,
  apiKey: string,
  base64: string,
  mimeType: string,
  model: string,
  signal?: AbortSignal,
  timeoutMs: number = TRANSCRIPTION_PROVIDER_TIMEOUT_MS,
  hints?: OpenAiSpeechHints,
): Promise<TranscriptionProviderResult> => {
  const base = normalizeBaseUrl(baseUrl);
  const url = `${base}/audio/transcriptions`;
  logger.debug(`transcribeWithOpenAi: model=${model} mimeType=${mimeType}`);

  const form = new FormData();
  const audio = new Blob([Buffer.from(base64, 'base64')], { type: mimeType });
  form.append('file', audio, audioFilenameForMimeType(mimeType));
  form.append('model', model);
  form.append('response_format', openAiResponseFormat(model));
  // A chunk caller's language (ISO 639-1) and background text; absent for every other path.
  if (hints?.language !== undefined && hints.language.length > 0) {
    form.append('language', hints.language);
  }
  if (hints?.prompt !== undefined && hints.prompt.length > 0) {
    form.append('prompt', hints.prompt);
  }
  if (hints?.wordTimes === true) {
    form.append(SPEECH_TIMESTAMP_GRANULARITY_FIELD, SPEECH_GRANULARITY_WORD);
    form.append(SPEECH_TIMESTAMP_GRANULARITY_FIELD, SPEECH_GRANULARITY_SEGMENT);
  }

  // ADR-245: an administrator typed this base. Resolve once, check, connect only there.
  const pin = await pinnedAxiosConfig(url, transcriptionResolution);
  const response = await httpPost<OpenAiTranscriptionResponse>(
    url,
    form,
    {
      // No explicit Content-Type: axios must set the multipart boundary itself,
      // and a hand-written header without one makes the API reject the body.
      headers: { Authorization: `Bearer ${apiKey}` },
      timeout: timeoutMs,
      // A video cancel aborts the in-flight request (axios CanceledError).
      signal,
      ...pin,
    },
    declaredHost(base),
  );

  const transcript = (response.text ?? '').trim();
  logger.debug(
    `transcribeWithOpenAi: received ${String(transcript.length)} characters, duration=${String(response.duration ?? 'absent')}`,
  );
  // verbose_json always carries `segments`; they are what gives a video's
  // transcript its timestamps. Seconds → whole ms, empty lines dropped.
  const segments = (response.segments ?? [])
    .map((segment) => ({
      startMs: Math.round((segment.start ?? 0) * 1000),
      endMs: Math.round((segment.end ?? segment.start ?? 0) * 1000),
      text: (segment.text ?? '').trim(),
    }))
    .filter((segment) => segment.text.length > 0);
  const words = wordsFromOpenAi(response.words);
  return {
    text: transcript,
    durationSeconds: response.duration,
    ...(words.length > 0 ? { words } : {}),
    ...(segments.length > 0 ? { segments } : {}),
    ...(typeof response.language === 'string' && response.language.length > 0
      ? { language: response.language }
      : {}),
  };
};
