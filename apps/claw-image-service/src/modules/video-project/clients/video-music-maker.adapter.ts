import { Injectable } from '@nestjs/common';
import { PaygMeter } from '@claw/shared-entitlements';

import { AUDIO_PROVIDER_CONNECTORS, AUDIO_PROVIDER_GEMINI } from '../../../common/constants';
import { AudioKind } from '../../../generated/prisma';
import { AUDIO_DEFAULT_FORMAT } from '../../audio-generation/constants/audio-generation.constants';
import { AudioExecutionManager } from '../../audio-generation/managers/audio-execution.manager';
import { AudioSettingsService } from '../../audio-generation/services/audio-settings.service';
import type { AudioSettlement } from '../../audio-generation/types/audio-generation.types';
import { isAudioCancelledError } from '../../audio-generation/utilities/audio-cancel.utility';
import { audioFailureCodeOf } from '../../audio-generation/utilities/audio-provider-error.utility';
import { abandonedAudioHold } from '../../audio-generation/utilities/audio-settlement.utility';
import { audioPriceKey } from '../../audio-generation/utilities/audio-wire.utility';
import { MS_PER_SECOND, MUSIC_HOLD_PREFIX } from '../constants/video-project-runtime.constants';
import type {
  AudioOutcome,
  AudioSettleInput,
  MediaPriceItem,
  MusicMakerPort,
} from '../types/video-ports.types';

/**
 * The background music of a video, made by the audio module's music path (Lyria: first model, backup model, each under
 * its own hold). One song is one unit; its length never goes past `media.music.maxSeconds` (the caller passes the
 * shorter of the video and that number). A lost settlement is finalized on one song, never released.
 */
@Injectable()
export class VideoMusicMakerAdapter implements MusicMakerPort {
  private readonly open = new Map<string, AudioSettlement>();

  constructor(
    private readonly execution: AudioExecutionManager,
    private readonly settings: AudioSettingsService,
    private readonly payg: PaygMeter,
  ) {}

  available(): boolean {
    return (
      this.settings.isEnabled(AudioKind.MUSIC) &&
      AUDIO_PROVIDER_CONNECTORS.has(AUDIO_PROVIDER_GEMINI)
    );
  }

  holdRequestIds(rowRequestId: string): string[] {
    const base = `${MUSIC_HOLD_PREFIX}${rowRequestId}`;
    // The backup model holds under the same id plus its name.
    return [base, `${base}:${this.settings.musicBackupModel()}`];
  }

  priceItem(units: number): MediaPriceItem {
    return {
      provider: AUDIO_PROVIDER_CONNECTORS.get(AUDIO_PROVIDER_GEMINI) ?? AUDIO_PROVIDER_GEMINI,
      model: audioPriceKey(this.settings.musicFirstModel()),
      imageUnits: units,
    };
  }

  async compose(request: Parameters<MusicMakerPort['compose']>[0]): Promise<AudioOutcome> {
    if (!this.available()) return { kind: 'UNAVAILABLE', reason: 'NO_MUSIC_VENDOR' };
    try {
      const result = await this.execution.execute({
        generationId: request.requestId,
        requestId: `${MUSIC_HOLD_PREFIX}${request.requestId}`,
        userId: request.userId,
        kind: AudioKind.MUSIC,
        provider: AUDIO_PROVIDER_GEMINI,
        model: this.settings.musicFirstModel(),
        prompt: request.prompt,
        voice: '',
        format: AUDIO_DEFAULT_FORMAT,
        language: null,
        speed: null,
        style: `about ${String(request.seconds)} seconds long`,
        instrumental: true,
        isCancelled: () => request.isCancelled(),
        onHoldReserved: (reservationId) => request.onHold(reservationId),
      });
      this.open.set(request.requestId, result.settlement);
      return {
        kind: 'MADE',
        audio: {
          fileId: result.fileId,
          ms: Math.round((result.durationSeconds ?? request.seconds) * MS_PER_SECOND),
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
      { toolCalls: 0, imageUnits: input.units },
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
