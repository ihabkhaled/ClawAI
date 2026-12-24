import { Injectable } from '@nestjs/common';
import { PaygMeter } from '@claw/shared-entitlements';

import {
  AUDIO_AUTO_MODEL,
  AUDIO_PROVIDER_AUTO,
  AUDIO_PROVIDER_CONNECTORS,
} from '../../../common/constants';
import { AudioKind } from '../../../generated/prisma';
import { AUDIO_DEFAULT_FORMAT } from '../../audio-generation/constants/audio-generation.constants';
import { AUDIO_PER_CHARACTER_PROVIDERS } from '../../audio-generation/constants/audio-speech-chain.constants';
import { AudioExecutionManager } from '../../audio-generation/managers/audio-execution.manager';
import { AudioSettingsService } from '../../audio-generation/services/audio-settings.service';
import type { AudioSettlement } from '../../audio-generation/types/audio-generation.types';
import type { AudioSpeechChainEntry } from '../../audio-generation/types/audio-speech-chain.types';
import { isAudioCancelledError } from '../../audio-generation/utilities/audio-cancel.utility';
import { audioFailureCodeOf } from '../../audio-generation/utilities/audio-provider-error.utility';
import { abandonedAudioHold } from '../../audio-generation/utilities/audio-settlement.utility';
import { audioPriceKey } from '../../audio-generation/utilities/audio-wire.utility';
import {
  FALLBACK_SPEECH_CHARS_PER_SECOND,
  MS_PER_SECOND,
  VOICE_HOLD_PREFIX,
} from '../constants/video-project-runtime.constants';
import type {
  AudioOutcome,
  AudioSettleInput,
  MediaPriceItem,
  VoiceMakerPort,
} from '../types/video-ports.types';

/**
 * The narration of a video, made by the speech chain the audio module already runs (admin order: Grok, then
 * ElevenLabs through OpenRouter, then Gemini). Nothing here talks to a vendor: it asks `AudioExecutionManager`, which
 * takes the hold, calls the chain and stores the file. The settlement is kept here and booked by the runner once its
 * row is stored; a settlement lost in a restart is finalized on the characters, never released (the vendor spoke).
 */
@Injectable()
export class VideoVoiceMakerAdapter implements VoiceMakerPort {
  private readonly open = new Map<string, AudioSettlement>();

  constructor(
    private readonly execution: AudioExecutionManager,
    private readonly settings: AudioSettingsService,
    private readonly payg: PaygMeter,
  ) {}

  /** The first entry of the admin list that bills characters: the only kind a quote can be asked for. */
  private pricedEntry(): AudioSpeechChainEntry | undefined {
    return this.settings
      .speechChain()
      .find((entry) => AUDIO_PER_CHARACTER_PROVIDERS.has(entry.provider));
  }

  available(): boolean {
    return this.settings.isEnabled(AudioKind.SPEECH) && this.pricedEntry() !== undefined;
  }

  holdRequestIds(rowRequestId: string): string[] {
    const base = `${VOICE_HOLD_PREFIX}${rowRequestId}`;
    // Each entry of the speech chain holds under its own suffix.
    return this.settings.speechChain().map((entry) => `${base}:${entry.provider}:${entry.model}`);
  }

  priceItem(characters: number): MediaPriceItem {
    const entry = this.pricedEntry();
    if (entry === undefined) throw new Error('no voice vendor with a price per character');
    return {
      provider: AUDIO_PROVIDER_CONNECTORS.get(entry.provider) ?? entry.provider,
      model: audioPriceKey(entry.model),
      ttsCharacters: characters,
    };
  }

  async speak(request: Parameters<VoiceMakerPort['speak']>[0]): Promise<AudioOutcome> {
    if (!this.available()) return { kind: 'UNAVAILABLE', reason: 'NO_VOICE_VENDOR' };
    if (request.text.length > this.settings.speechMaxLetters()) {
      return { kind: 'UNAVAILABLE', reason: 'TEXT_TOO_LONG' };
    }
    try {
      const result = await this.execution.execute({
        generationId: request.requestId,
        requestId: `${VOICE_HOLD_PREFIX}${request.requestId}`,
        userId: request.userId,
        kind: AudioKind.SPEECH,
        provider: AUDIO_PROVIDER_AUTO,
        model: AUDIO_AUTO_MODEL,
        prompt: request.text,
        voice: '',
        format: AUDIO_DEFAULT_FORMAT,
        language: request.language,
        speed: null,
        style: null,
        instrumental: false,
        isCancelled: () => request.isCancelled(),
        onHoldReserved: (reservationId) => request.onHold(reservationId),
      });
      this.open.set(request.requestId, result.settlement);
      const measured = result.durationSeconds;
      const seconds =
        measured !== null && measured > 0
          ? measured
          : request.text.length / FALLBACK_SPEECH_CHARS_PER_SECOND;
      return {
        kind: 'MADE',
        audio: {
          fileId: result.fileId,
          ms: Math.round(seconds * MS_PER_SECOND),
          bytes: result.sizeBytes,
          vendorMicroUsd: null,
        },
      };
    } catch (error: unknown) {
      const reason = isAudioCancelledError(error) ? 'CANCELLED' : audioFailureCodeOf(error);
      return { kind: 'UNAVAILABLE', reason };
    }
  }

  async settle(input: AudioSettleInput): Promise<void> {
    const settlement = this.open.get(input.requestId);
    if (settlement !== undefined) {
      await this.execution.settle(settlement);
      this.open.delete(input.requestId);
      return;
    }
    if (input.reservationId === null) return;
    await this.payg.finalize(
      abandonedAudioHold(input.reservationId),
      { promptTokens: 0, completionTokens: 0, cachedPromptTokens: 0, reasoningTokens: 0 },
      { toolCalls: 0, ttsCharacters: input.units },
    );
  }

  async release(requestId: string, reservationId: string | null): Promise<void> {
    const settlement = this.open.get(requestId);
    if (settlement !== undefined) {
      await this.execution.releaseUnpersisted(settlement);
      this.open.delete(requestId);
      return;
    }
    if (reservationId !== null) await this.execution.releaseAbandoned(reservationId, requestId);
  }
}
