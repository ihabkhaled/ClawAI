import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { isPaygCreditExhaustedError, type PaygHold, PaygMeter } from '@claw/shared-entitlements';
import { PaygSurface } from '@claw/shared-types';
import { buildInterServiceAuthHeader, httpGet, httpPost } from '@common/utilities';

import { AppConfig } from '../../../app/config/app.config';
import {
  AUDIO_PROVIDER_AUTO,
  AUDIO_PROVIDER_CONNECTORS,
  AUDIO_PROVIDER_GEMINI,
  AUDIO_PROVIDER_OPENAI,
} from '../../../common/constants';
import { AudioKind } from '../../../generated/prisma';
import { AudioFailureCode } from '../../../common/enums';
import { BusinessException } from '../../../common/errors';
import { AUDIO_CLIENTS } from '../constants/audio-provider-clients.constants';
import {
  AUDIO_CHAIN_STOP_CODES,
  AUDIO_MUSIC_BACKUP_CODES,
  AUDIO_UNPRICED_CODE,
} from '../constants/audio-speech-chain.constants';
import {
  AUDIO_CANCELLED_RELEASE_REASON,
  AUDIO_CONNECTOR_TIMEOUT_MS,
  AUDIO_MAX_BYTES,
  AUDIO_STALE_AFTER_MS,
  AUDIO_STALE_RELEASE_REASON,
  AUDIO_STORE_FAILED_RELEASE_REASON,
  AUDIO_STORE_TIMEOUT_MS,
  GEMINI_DEFAULT_BASE_URL,
  OPENAI_DEFAULT_BASE_URL,
} from '../constants/audio-generation.constants';
import type {
  AudioProviderConfig,
  AudioSettlement,
  AudioSynthesisRequest,
  ConnectorConfigResponse,
  ExecuteAudioInput,
  ExecuteAudioResult,
  StoreAudioResponse,
} from '../types/audio-generation.types';
import { audioCancelled, isAudioCancelledError } from '../utilities/audio-cancel.utility';
import { audioFailure, audioFailureCodeOf } from '../utilities/audio-provider-error.utility';
import {
  abandonedAudioHold,
  audioHoldUnits,
  audioMeterMode,
  audioSettlement,
} from '../utilities/audio-settlement.utility';
import {
  answeredVoiceOf,
  sentVoiceOf,
  speechVoiceForEntry,
} from '../utilities/audio-speech-chain.utility';
import { audioPriceKey } from '../utilities/audio-wire.utility';
import { AudioSettingsService } from '../services/audio-settings.service';

const FILE_EXTENSIONS: ReadonlyMap<string, string> = new Map([
  ['audio/mpeg', 'mp3'],
  ['audio/wav', 'wav'],
]);

/**
 * One paid audio generation: reserve a hold sized on the expected units (characters,
 * one song, or Gemini tokens), make the provider's single synchronous call, store the
 * file, then hand back a settlement the caller finalizes only after the asset row is
 * written (rule 37 item 17). A failure anywhere before that releases the hold: the
 * user got no audio, so the user pays nothing.
 */
@Injectable()
export class AudioExecutionManager {
  private readonly logger = new Logger(AudioExecutionManager.name);

  constructor(
    private readonly payg: PaygMeter,
    private readonly settings: AudioSettingsService,
  ) {}

  async execute(input: ExecuteAudioInput): Promise<ExecuteAudioResult> {
    if (input.kind === AudioKind.MUSIC) {
      return this.executeMusic(input);
    }
    return input.provider === AUDIO_PROVIDER_AUTO
      ? this.executeSpeechChain(input)
      : this.executeOne(input);
  }

  /**
   * Music: the model asked for first; if it is down, over quota, too slow or unpriced and it is
   * the seeded first model, the backup model runs under its own hold and its own settlement. A
   * refused brief or a refused credit never moves to the backup.
   */
  private async executeMusic(input: ExecuteAudioInput): Promise<ExecuteAudioResult> {
    const backup = this.settings.musicBackupModel();
    if (input.model !== this.settings.musicFirstModel() || backup === input.model) {
      return this.executeOne(input);
    }
    try {
      return await this.executeOne(input);
    } catch (error: unknown) {
      if (!this.movesToMusicBackup(error)) {
        throw error;
      }
      this.logger.warn(
        `musicBackup: model=${input.model} failed code=${audioFailureCodeOf(error)}, trying model=${backup}`,
      );
      return this.executeOne({
        ...input,
        model: backup,
        requestId: `${input.requestId}:${backup}`,
      });
    }
  }

  private movesToMusicBackup(error: unknown): boolean {
    return (
      !isAudioCancelledError(error) &&
      error instanceof BusinessException &&
      AUDIO_MUSIC_BACKUP_CODES.has(error.code)
    );
  }

  /**
   * Walks the ordered speech list. Every attempt is its own hold under its own request id,
   * released before the next entry starts, so a fallback that answers is the only charge.
   * An entry with no connector, no client or no price row is skipped; a cancel, a credit
   * refusal, a refused text or a storage failure ends the walk.
   */
  private async executeSpeechChain(input: ExecuteAudioInput): Promise<ExecuteAudioResult> {
    const startedAt = Date.now();
    let lastError: unknown;
    const timeoutMs = this.settings.timeoutMs(input.kind);
    for (const entry of this.settings.speechChain()) {
      if (!AUDIO_CLIENTS.has(`${input.kind}:${entry.provider}`)) {
        continue;
      }
      if (lastError !== undefined && !this.fitsInJobWindow(startedAt, timeoutMs)) {
        break;
      }
      try {
        return await this.executeOne({
          ...input,
          provider: entry.provider,
          model: entry.model,
          voice: speechVoiceForEntry(entry, input.voice),
          requestId: `${input.requestId}:${entry.provider}:${entry.model}`,
        });
      } catch (error: unknown) {
        if (this.endsChain(error)) {
          throw error;
        }
        lastError = error;
        this.logger.warn(
          `speechChain: skipped provider=${entry.provider} model=${entry.model} code=${audioFailureCodeOf(error)}`,
        );
      }
    }
    throw (
      lastError ??
      audioFailure(AudioFailureCode.CONNECTOR_NOT_CONFIGURED, 'no speech voice is available')
    );
  }

  private fitsInJobWindow(startedAt: number, timeoutMs: number): boolean {
    return Date.now() - startedAt + timeoutMs < AUDIO_STALE_AFTER_MS;
  }

  private endsChain(error: unknown): boolean {
    if (isAudioCancelledError(error)) {
      return true;
    }
    if (!(error instanceof BusinessException)) {
      return false;
    }
    if (error.getStatus() === Number(HttpStatus.PAYMENT_REQUIRED)) {
      return error.code !== AUDIO_UNPRICED_CODE;
    }
    return AUDIO_CHAIN_STOP_CODES.has(error.code);
  }

  private async executeOne(input: ExecuteAudioInput): Promise<ExecuteAudioResult> {
    const startedAt = Date.now();
    const connector = AUDIO_PROVIDER_CONNECTORS.get(input.provider);
    const client = AUDIO_CLIENTS.get(`${input.kind}:${input.provider}`);
    if (connector === undefined || client === undefined) {
      throw new BusinessException(
        `Unsupported audio provider or kind: ${input.kind} ${input.provider}`,
        'UNSUPPORTED_AUDIO_PROVIDER',
      );
    }
    await this.assertNotCancelled(input, undefined);
    const config = await this.fetchConnectorConfig(connector, input.provider);
    const units = audioHoldUnits(input);
    const hold = await this.reserveHold(input, connector, units);
    await this.recordHold(input, hold);

    let result: Awaited<ReturnType<typeof client.synthesize>>;
    try {
      await this.assertNotCancelled(input, hold);
      this.assertNotClamped(hold);
      result = await client.synthesize(config, this.synthesisRequest(input, hold));
    } catch (error: unknown) {
      // Idempotent on the auth side: a hold already released is a no-op.
      await this.payg.release(hold, 'PROVIDER_ERROR');
      throw error;
    }
    if (result.bytes.length === 0) {
      await this.payg.release(hold, 'PROVIDER_ERROR');
      throw audioFailure(AudioFailureCode.NO_AUDIO_RETURNED, 'the provider sent an empty file');
    }
    if (result.bytes.length > AUDIO_MAX_BYTES) {
      await this.payg.release(hold, AUDIO_STORE_FAILED_RELEASE_REASON);
      throw audioFailure(AudioFailureCode.AUDIO_TOO_LARGE, `${String(result.bytes.length)} bytes`);
    }

    const settlement = audioSettlement(hold, input, result.usage, units);
    await this.settleIfCancelledAfterVendor(input, settlement);
    let fileId: string;
    try {
      fileId = await this.storeAudio(input, result.bytes, result.mimeType);
    } catch (error: unknown) {
      await this.releaseUnpersisted(settlement);
      throw error;
    }
    return {
      fileId,
      sizeBytes: result.bytes.length,
      mimeType: result.mimeType,
      durationSeconds: result.durationSeconds,
      latencyMs: Date.now() - startedAt,
      settlement,
      answered: {
        provider: input.provider,
        model: input.model,
        voice:
          input.kind === AudioKind.SPEECH
            ? answeredVoiceOf(input.provider, sentVoiceOf(input))
            : null,
      },
    };
  }

  /** What one vendor call gets: the text, the voice and every option the request carried. */
  private synthesisRequest(input: ExecuteAudioInput, hold: PaygHold): AudioSynthesisRequest {
    const language = input.language?.trim() ?? '';
    const style = input.style?.trim() ?? '';
    const isSpeech = input.kind === AudioKind.SPEECH;
    return {
      model: input.model,
      prompt: input.prompt,
      voice: input.voice,
      format: input.format,
      timeoutMs: this.settings.timeoutMs(input.kind),
      ...(audioMeterMode(input.kind, input.provider, input.model) === 'TOKENS'
        ? { maxOutputTokens: hold.maxOutputTokens }
        : {}),
      ...(isSpeech ? { chunkCharacters: this.settings.speechChunkLetters() } : {}),
      ...(isSpeech && language.length > 0 ? { language } : {}),
      ...(isSpeech && input.speed !== undefined && input.speed !== null
        ? { speed: input.speed }
        : {}),
      ...(style.length > 0 ? { style } : {}),
      ...(!isSpeech && input.instrumental === true ? { instrumental: true } : {}),
    };
  }

  /** Finalizes a paid attempt on its measured units, after the audio is persisted. */
  async settle(settlement: AudioSettlement): Promise<void> {
    await this.payg.finalize(settlement.hold, settlement.usage, settlement.calls);
    this.logger.log(
      `audioSettlement reservationId=${String(settlement.hold.reservationId)} outcome=FINALIZED heldMicroUsd=${String(settlement.hold.heldMicroUsd)}`,
    );
  }

  /**
   * A Stop that arrives after the vendor has already made the audio: the vendor billed it, so the hold is
   * finalized on the measured units, never released. A Stop before the vendor call released the hold already.
   */
  private async settleIfCancelledAfterVendor(
    input: ExecuteAudioInput,
    settlement: AudioSettlement,
  ): Promise<void> {
    if (!(await input.isCancelled())) {
      return;
    }
    await this.settle(settlement);
    this.logger.log(
      `execute: cancelled after the vendor answered — provider=${input.provider} generationId=${input.generationId} settled`,
    );
    throw audioCancelled();
  }

  /** Gives the hold back when the audio could not be persisted. */
  async releaseUnpersisted(settlement: AudioSettlement): Promise<void> {
    await this.payg.release(settlement.hold, AUDIO_STORE_FAILED_RELEASE_REASON);
    this.logger.warn(
      `audioSettlement reservationId=${String(settlement.hold.reservationId)} outcome=RELEASED reason=STORE_FAILED`,
    );
  }

  /** Gives back the hold of an attempt whose process died (stale-job recovery). */
  async releaseAbandoned(reservationId: string, generationId: string): Promise<void> {
    await this.payg.release(abandonedAudioHold(reservationId), AUDIO_STALE_RELEASE_REASON);
    this.logger.log(
      `audioSettlement reservationId=${reservationId} generationId=${generationId} outcome=RELEASED reason=INTERRUPTED`,
    );
  }

  /**
   * Gemini TTS bills output tokens, so a ceiling clamped to the balance would cut the
   * speech off mid-sentence. The money goes back and the user is told, never a partial.
   */
  private assertNotClamped(hold: PaygHold): void {
    if (!hold.clamped) {
      return;
    }
    throw new BusinessException(
      'Audio generation is not covered by the available credit',
      'PAYG_CREDIT_CLAMPED',
      HttpStatus.PAYMENT_REQUIRED,
    );
  }

  private async assertNotCancelled(
    input: ExecuteAudioInput,
    hold: PaygHold | undefined,
  ): Promise<void> {
    if (!(await input.isCancelled())) {
      return;
    }
    if (hold !== undefined) {
      await this.payg.release(hold, AUDIO_CANCELLED_RELEASE_REASON);
    }
    this.logger.log(
      `execute: cancelled — provider=${input.provider} generationId=${input.generationId} holdReleased=${String(hold !== undefined)}`,
    );
    throw audioCancelled();
  }

  private async reserveHold(
    input: ExecuteAudioInput,
    connector: string,
    units: ReturnType<typeof audioHoldUnits>,
  ): Promise<PaygHold> {
    try {
      const hold = await this.payg.reserve({
        userId: input.userId,
        requestId: input.requestId,
        provider: connector,
        // The PRICE row: the bare model id the routing seed prices.
        model: audioPriceKey(input.model),
        surface: PaygSurface.TTS,
        cachedPromptTokens: 0,
        ...units,
      });
      this.logger.log(
        `reserveHold: provider=${connector} model=${input.model} kind=${input.kind} metered=${String(hold.metered)} held=${String(hold.heldMicroUsd)}`,
      );
      return hold;
    } catch (error: unknown) {
      if (isPaygCreditExhaustedError(error)) {
        this.logger.warn(
          `reserveHold: refused provider=${connector} code=${error.errorCode} available=${String(error.availableMicroUsd)}`,
        );
        throw new BusinessException(
          'Audio generation is not covered by the available credit',
          error.errorCode,
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
      this.logger.error('reserveHold: unexpected meter failure');
      throw error;
    }
  }

  private async recordHold(input: ExecuteAudioInput, hold: PaygHold): Promise<void> {
    if (!hold.metered || hold.reservationId === null) {
      return;
    }
    try {
      await input.onHoldReserved(hold.reservationId);
    } catch {
      this.logger.warn(
        `recordHold: could not store reservationId=${hold.reservationId} generationId=${input.generationId}`,
      );
    }
  }

  private async fetchConnectorConfig(
    connector: string,
    provider: string,
  ): Promise<AudioProviderConfig> {
    const config = AppConfig.get();
    const url = `${config.CONNECTOR_SERVICE_URL}/api/v1/internal/connectors/config?provider=${encodeURIComponent(connector)}`;
    try {
      const result = await httpGet<ConnectorConfigResponse>(url, {
        timeout: AUDIO_CONNECTOR_TIMEOUT_MS,
        headers: { Authorization: buildInterServiceAuthHeader() },
      });
      return {
        apiKey: result.apiKey,
        baseUrl: result.baseUrl ?? this.defaultBaseUrl(provider),
      };
    } catch {
      this.logger.error(`fetchConnectorConfig: failed to fetch config for ${connector}`);
      throw audioFailure(AudioFailureCode.CONNECTOR_NOT_CONFIGURED, connector);
    }
  }

  /** Vendors with no entry answer an empty base: their adapter uses its own documented host. */
  private defaultBaseUrl(provider: string): string {
    if (provider === AUDIO_PROVIDER_GEMINI) {
      return GEMINI_DEFAULT_BASE_URL;
    }
    return provider === AUDIO_PROVIDER_OPENAI ? OPENAI_DEFAULT_BASE_URL : '';
  }

  private async storeAudio(
    input: ExecuteAudioInput,
    bytes: Buffer,
    mimeType: string,
  ): Promise<string> {
    const config = AppConfig.get();
    try {
      const stored = await httpPost<StoreAudioResponse>(
        `${config.FILE_SERVICE_URL}/api/v1/internal/files/store-generated-audio`,
        {
          userId: input.userId,
          filename: `generated-${input.kind.toLowerCase()}-${String(Date.now())}.${FILE_EXTENSIONS.get(mimeType) ?? 'mp3'}`,
          mimeType,
          base64Data: bytes.toString('base64'),
          transcript: input.prompt.slice(0, 20_000),
        },
        {
          timeout: AUDIO_STORE_TIMEOUT_MS,
          headers: { Authorization: buildInterServiceAuthHeader() },
        },
      );
      return stored.fileId;
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`storeAudio: file-service refused the generated audio — ${detail}`);
      throw audioFailure(AudioFailureCode.STORAGE_FAILED, detail);
    }
  }
}
