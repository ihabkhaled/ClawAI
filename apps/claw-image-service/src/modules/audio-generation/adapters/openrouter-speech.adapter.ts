import { Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';
import { httpPost } from '@common/utilities';

import { AudioFailureCode } from '../../../common/enums';
import { BusinessException } from '../../../common/errors';
import {
  AUDIO_MAX_BYTES,
  AUDIO_MIME_MP3,
  AUDIO_REQUEST_TIMEOUT_MS,
} from '../constants/audio-generation.constants';
import { OPENROUTER_SPEECH_RESPONSE_FORMAT } from '../constants/openrouter-speech.constants';
import type {
  AudioProviderConfig,
  AudioProviderResult,
  AudioSynthesisRequest,
} from '../types/audio-generation.types';
import type { OpenRouterSpeechOptions } from '../types/openrouter-speech.types';
import { audioFailure } from '../utilities/audio-provider-error.utility';
import { openAiAuthHeaders } from '../utilities/audio-wire.utility';
import { toOpenRouterSpeechException } from '../utilities/openrouter-speech-error.utility';
import { openRouterBase } from '../utilities/openrouter-speech-wire.utility';
import {
  openRouterSpeechLimit,
  splitSpeechText,
} from '../utilities/openrouter-speech-text.utility';
import {
  openRouterInstructions,
  openRouterSpeed,
  openRouterVoiceFor,
} from '../utilities/openrouter-speech-voice.utility';
import { readableVendorError } from '../utilities/audio-vendor-error.utility';

const logger = new Logger('OpenRouterSpeechAdapter');

/**
 * OpenRouter `POST /audio/speech`: raw mp3 bytes back, no usage, so the caller settles on the
 * characters it sent. Text longer than the model's limit is cut at sentence ends and the
 * pieces are spoken one after another into one mp3.
 */
export const synthesizeOpenRouterSpeech = async (
  config: AudioProviderConfig,
  request: AudioSynthesisRequest,
  options: OpenRouterSpeechOptions = {},
): Promise<AudioProviderResult> => {
  const base = openRouterBase(config);
  const model = request.model.trim();
  const modelLimit = openRouterSpeechLimit(model, options.maxCharacters);
  // The admin chunk size can only make the pieces smaller than what the model takes.
  const limit =
    request.chunkCharacters === undefined
      ? modelLimit
      : Math.min(modelLimit, request.chunkCharacters);
  const instructions = openRouterInstructions(model, options.instructions ?? request.style);
  const speed = openRouterSpeed(model, options.speed ?? request.speed);
  const pieces = splitSpeechText(request.prompt, limit);
  if (pieces.length === 0) {
    throw audioFailure(AudioFailureCode.CONTENT_REJECTED, 'the text is empty');
  }
  const voice = openRouterVoiceFor(model, request.voice);
  logger.log(
    `synthesize: model=${model} voice=${voice} characters=${String(request.prompt.length)} pieces=${String(pieces.length)}`,
  );
  const parts: Buffer[] = [];
  let total = 0;
  try {
    for (const piece of pieces) {
      const data = await httpPost<ArrayBuffer>(
        `${base}/audio/speech`,
        {
          model,
          input: piece,
          ...(voice.length > 0 ? { voice } : {}),
          response_format: OPENROUTER_SPEECH_RESPONSE_FORMAT,
          ...(instructions === undefined ? {} : { instructions }),
          ...(speed === undefined || speed === 1 ? {} : { speed }),
        },
        {
          headers: openAiAuthHeaders(config),
          timeout: request.timeoutMs ?? AUDIO_REQUEST_TIMEOUT_MS,
          responseType: 'arraybuffer',
          maxContentLength: AUDIO_MAX_BYTES,
        },
        declaredHost(base),
      );
      const bytes = Buffer.from(data);
      if (bytes.length === 0) {
        throw audioFailure(AudioFailureCode.NO_AUDIO_RETURNED, 'OpenRouter returned an empty file');
      }
      total += bytes.length;
      if (total > AUDIO_MAX_BYTES) {
        throw audioFailure(AudioFailureCode.AUDIO_TOO_LARGE);
      }
      parts.push(bytes);
    }
    return {
      bytes: Buffer.concat(parts),
      mimeType: AUDIO_MIME_MP3,
      durationSeconds: null,
      usage: null,
    };
  } catch (error: unknown) {
    if (error instanceof BusinessException) {
      throw error;
    }
    const vendor = readableVendorError(error, [config.apiKey, ...pieces]);
    logger.warn(
      `synthesize: model=${model} voice=${voice} status=${String(vendor.status)} vendor="${vendor.message}"`,
    );
    throw toOpenRouterSpeechException(vendor.error);
  }
};
