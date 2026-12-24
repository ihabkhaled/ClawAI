import { Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';
import { httpPost } from '@common/utilities';

import { AudioFailureCode } from '../../../common/enums';
import { BusinessException } from '../../../common/errors';
import { trimTrailingSlashes } from '../../../common/utilities/trailing-slash.utility';
import {
  AUDIO_MIME_MP3,
  AUDIO_MIME_WAV,
  AUDIO_REQUEST_TIMEOUT_MS,
} from '../constants/audio-generation.constants';
import {
  XAI_SPEECH_AUTO_LANGUAGE,
  XAI_SPEECH_DEFAULT_BASE_URL,
  XAI_SPEECH_DEFAULT_VOICE,
  XAI_SPEECH_MAX_CHARACTERS,
  XAI_SPEECH_MP3_BIT_RATE,
  XAI_SPEECH_SAMPLE_RATE,
  XAI_SPEECH_SPEED_MAX,
  XAI_SPEECH_SPEED_MIN,
} from '../constants/xai-speech.constants';
import type { AudioProviderConfig, AudioProviderResult } from '../types/audio-generation.types';
import type { XaiSpeechBody, XaiSpeechRequest } from '../types/xai-speech.types';
import { audioFailure, toAudioProviderException } from '../utilities/audio-provider-error.utility';
import { readableVendorError } from '../utilities/audio-vendor-error.utility';

const logger = new Logger('XaiSpeechAdapter');

export const xaiSpeechSpeed = (speed: number | undefined): number =>
  speed === undefined || !Number.isFinite(speed)
    ? 1
    : Math.min(XAI_SPEECH_SPEED_MAX, Math.max(XAI_SPEECH_SPEED_MIN, speed));

/**
 * xAI `POST <base>/tts`: one synchronous call that answers with raw audio bytes and no
 * usage, so the caller settles on the characters it sent ($ per character).
 */
export const synthesizeXaiSpeech = async (
  config: AudioProviderConfig,
  request: XaiSpeechRequest,
): Promise<AudioProviderResult> => {
  if (request.prompt.length > XAI_SPEECH_MAX_CHARACTERS) {
    throw audioFailure(AudioFailureCode.PROVIDER_REJECTED, 'text is too long for one request');
  }
  const configured = trimTrailingSlashes(config.baseUrl);
  const base = configured.length === 0 ? XAI_SPEECH_DEFAULT_BASE_URL : configured;
  const wav = request.format === 'wav';
  const language = request.language?.trim() ?? '';
  const voice = request.voice.trim();
  const body: XaiSpeechBody = {
    text: request.prompt,
    language: language.length === 0 ? XAI_SPEECH_AUTO_LANGUAGE : language,
    voice_id: voice.length === 0 ? XAI_SPEECH_DEFAULT_VOICE : voice,
    speed: xaiSpeechSpeed(request.speed),
    output_format: wav
      ? { codec: 'wav', sample_rate: XAI_SPEECH_SAMPLE_RATE }
      : { codec: 'mp3', sample_rate: XAI_SPEECH_SAMPLE_RATE, bit_rate: XAI_SPEECH_MP3_BIT_RATE },
  };
  logger.log(
    `synthesize: language=${body.language} voice=${body.voice_id} characters=${String(request.prompt.length)}`,
  );
  try {
    const data = await httpPost<ArrayBuffer>(
      `${base}/tts`,
      body,
      {
        headers: { Authorization: `Bearer ${config.apiKey}` },
        timeout: request.timeoutMs ?? AUDIO_REQUEST_TIMEOUT_MS,
        responseType: 'arraybuffer',
        maxContentLength: Infinity,
      },
      declaredHost(base),
    );
    const bytes = Buffer.from(data);
    if (bytes.length === 0) {
      throw audioFailure(AudioFailureCode.NO_AUDIO_RETURNED, 'xAI returned an empty file');
    }
    return {
      bytes,
      mimeType: wav ? AUDIO_MIME_WAV : AUDIO_MIME_MP3,
      durationSeconds: null,
      usage: null,
    };
  } catch (error: unknown) {
    if (error instanceof BusinessException) {
      throw error;
    }
    const vendor = readableVendorError(error, [config.apiKey, request.prompt]);
    logger.warn(
      `synthesize: voice=${body.voice_id} status=${String(vendor.status)} vendor="${vendor.message}"`,
    );
    throw toAudioProviderException(vendor.error, 'xAI');
  }
};
