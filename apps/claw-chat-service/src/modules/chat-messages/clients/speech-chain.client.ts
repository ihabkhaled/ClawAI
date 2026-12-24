import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import {
  SPEECH_CHAIN_PATH,
  SPEECH_CHAIN_TIMEOUT_MS,
  SPEECH_CHAIN_TTL_MS,
} from '../constants/speech.constants';
import type { CachedTtsVoiceCandidates, TtsVoiceCandidateWire } from '../types/speech.types';

/**
 * The speech voice list `AUDIO_AUTO` walks in image-service (Grok, ElevenLabs through OpenRouter,
 * then Google; the admin sets it in the `media` settings), the default for "Read aloud". Cached for
 * a minute like `TtsVoiceCandidatesClient`; an unreachable image-service reuses the last list and
 * one never reached gives an empty list, which leaves only the admin's own TTS_VOICE rows.
 */
@Injectable()
export class SpeechChainClient {
  private readonly logger = new Logger(SpeechChainClient.name);
  private cached: CachedTtsVoiceCandidates | null = null;

  async resolve(now: () => number = Date.now): Promise<readonly TtsVoiceCandidateWire[]> {
    if (this.cached !== null && this.cached.expiresAt > now()) {
      return this.cached.candidates;
    }
    try {
      const response = await httpRequest<readonly TtsVoiceCandidateWire[]>({
        url: `${AppConfig.get().IMAGE_SERVICE_URL}${SPEECH_CHAIN_PATH}`,
        method: 'GET',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: SPEECH_CHAIN_TIMEOUT_MS,
      });
      if (!response.ok || !Array.isArray(response.data)) {
        this.logger.warn(`resolve: image-service returned ${String(response.status)}`);
        return this.cached?.candidates ?? [];
      }
      this.cached = { candidates: response.data, expiresAt: now() + SPEECH_CHAIN_TTL_MS };
      return response.data;
    } catch (error: unknown) {
      this.logger.warn(`resolve: ${error instanceof Error ? error.name : 'error'}`);
      return this.cached?.candidates ?? [];
    }
  }
}
