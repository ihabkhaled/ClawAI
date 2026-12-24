import { declaredHost } from '@claw/shared-utilities';
import { httpPost } from '@common/utilities';

import { AudioFailureCode } from '../../../common/enums';
import { AUDIO_REQUEST_TIMEOUT_MS } from '../constants/audio-generation.constants';
import {
  GEMINI_TTS_AUDIO_TYPE,
  GEMINI_TTS_INTERACTIONS_MODEL_PREFIX,
  GEMINI_TTS_INTERACTIONS_PATH,
  GEMINI_TTS_MODEL_OUTPUT_STEP,
  GEMINI_TTS_RESPONSE_MIME_WAV,
  GEMINI_TTS_SPEECH_METADATA_TYPE,
  GEMINI_TTS_TEXT_TYPE,
  GEMINI_TTS_USER_INPUT_TYPE,
} from '../constants/gemini-speech.constants';
import type {
  AudioProviderConfig,
  AudioProviderUsage,
  GeminiSpeechResponse,
} from '../types/audio-generation.types';
import type {
  GeminiSpeechInteractionResponse,
  GeminiSpeechPiece,
  GeminiSpeechRequest,
} from '../types/gemini-speech.types';
import { audioFailure, toAudioProviderException } from './audio-provider-error.utility';
import { geminiAuthHeaders } from './audio-wire.utility';
import { toWavClip } from './audio-wav.utility';

export function usesInteractions(model: string): boolean {
  return model.startsWith(GEMINI_TTS_INTERACTIONS_MODEL_PREFIX);
}

function noAudio(blockReason: string | undefined): Error {
  return audioFailure(
    blockReason === undefined
      ? AudioFailureCode.NO_AUDIO_RETURNED
      : AudioFailureCode.CONTENT_REJECTED,
    blockReason ?? 'Gemini returned no audio',
  );
}

/** 3.8 TTS: `POST /interactions`, style as a `speech_metadata` annotation, WAV back in `steps[]`. */
export async function synthesizeInteraction(
  config: AudioProviderConfig,
  base: string,
  model: string,
  text: string,
  request: GeminiSpeechRequest,
): Promise<GeminiSpeechPiece> {
  const style = request.style?.trim() ?? '';
  let response: GeminiSpeechInteractionResponse;
  try {
    response = await httpPost<GeminiSpeechInteractionResponse>(
      `${base}${GEMINI_TTS_INTERACTIONS_PATH}`,
      {
        model,
        input: [
          {
            type: GEMINI_TTS_USER_INPUT_TYPE,
            content: [
              {
                type: GEMINI_TTS_TEXT_TYPE,
                text,
                ...(style.length === 0
                  ? {}
                  : { annotations: [{ type: GEMINI_TTS_SPEECH_METADATA_TYPE, style }] }),
              },
            ],
          },
        ],
        response_format: { type: GEMINI_TTS_AUDIO_TYPE, mime_type: GEMINI_TTS_RESPONSE_MIME_WAV },
        generation_config: { speech_config: [{ voice: request.voice }] },
      },
      {
        headers: geminiAuthHeaders(config),
        timeout: request.timeoutMs ?? AUDIO_REQUEST_TIMEOUT_MS,
      },
      declaredHost(base),
    );
  } catch (error: unknown) {
    throw toAudioProviderException(error, 'Gemini');
  }
  const block = (response.steps ?? [])
    .filter((step) => step.type === GEMINI_TTS_MODEL_OUTPUT_STEP)
    .flatMap((step) => step.content ?? [])
    .find(
      (part) =>
        part.type === GEMINI_TTS_AUDIO_TYPE && part.data !== undefined && part.data.length > 0,
    );
  if (block?.data === undefined) {
    throw noAudio(undefined);
  }
  return { clip: toWavClip(Buffer.from(block.data, 'base64'), block.mime_type ?? ''), usage: null };
}

/** Older TTS models: `generateContent` with the AUDIO modality; 16-bit PCM or a finished WAV back. */
export async function synthesizeGenerateContent(
  config: AudioProviderConfig,
  base: string,
  model: string,
  text: string,
  request: GeminiSpeechRequest,
): Promise<GeminiSpeechPiece> {
  let response: GeminiSpeechResponse;
  try {
    response = await httpPost<GeminiSpeechResponse>(
      `${base}/models/${encodeURIComponent(model)}:generateContent`,
      {
        contents: [{ parts: [{ text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          ...(request.maxOutputTokens === undefined
            ? {}
            : { maxOutputTokens: request.maxOutputTokens }),
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: request.voice } },
          },
        },
      },
      {
        headers: geminiAuthHeaders(config),
        timeout: request.timeoutMs ?? AUDIO_REQUEST_TIMEOUT_MS,
      },
      declaredHost(base),
    );
  } catch (error: unknown) {
    throw toAudioProviderException(error, 'Gemini');
  }
  const inline = response.candidates?.[0]?.content?.parts?.find(
    (part) => part.inlineData?.data !== undefined && part.inlineData.data.length > 0,
  )?.inlineData;
  if (inline?.data === undefined) {
    throw noAudio(response.promptFeedback?.blockReason);
  }
  const usage = response.usageMetadata;
  return {
    clip: toWavClip(Buffer.from(inline.data, 'base64'), inline.mimeType ?? ''),
    usage:
      usage?.promptTokenCount === undefined || usage.candidatesTokenCount === undefined
        ? null
        : { promptTokens: usage.promptTokenCount, completionTokens: usage.candidatesTokenCount },
  };
}

export function sumUsage(pieces: GeminiSpeechPiece[]): AudioProviderUsage | null {
  let promptTokens = 0;
  let completionTokens = 0;
  for (const piece of pieces) {
    if (piece.usage === null) {
      return null;
    }
    promptTokens += piece.usage.promptTokens;
    completionTokens += piece.usage.completionTokens;
  }
  return { promptTokens, completionTokens };
}
