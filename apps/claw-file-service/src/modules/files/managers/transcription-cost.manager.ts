import { Injectable, Logger } from '@nestjs/common';
import { type PaygSurface } from '@claw/shared-types';
import { TranscriptionRateClient } from '../clients/transcription-rate.client';
import { LOCAL_TRANSCRIPTION_PROVIDER } from '../constants/transcription.constants';
import { TranscriptionPlatformCostRepository } from '../repositories/transcription-platform-cost.repository';
import {
  type TranscribeChunkFailedAttempt,
  type TranscriptionPricedAudio,
} from '../types/transcribe-chunk.types';
import {
  type TranscriptionProviderResult,
  type TranscriptionUnusableCall,
} from '../types/transcription.types';
import { estimateChunkCostMicroUsd } from '../utilities/transcribe-chunk-cost.utility';
import { holdAudioSeconds, measuredAudioSeconds } from '../utilities/transcription-payg.utility';

/**
 * What the PLATFORM pays for a provider call. One pricing for both payers: the chunk route sends
 * the figure to its caller (live-service books it), and on the user-metered paths, where the hold of
 * an unusable answer is released, it is booked here in `transcription_platform_costs`. Never a user
 * charge: the PAYG meter owns those.
 */
@Injectable()
export class TranscriptionCostManager {
  private readonly logger = new Logger(TranscriptionCostManager.name);

  constructor(
    private readonly rates: TranscriptionRateClient,
    private readonly ledger: TranscriptionPlatformCostRepository,
  ) {}

  /** The estimate for one answered call. LOCAL is free; an unreadable rate card is unknown. */
  async estimate(
    provider: string,
    model: string,
    result: TranscriptionProviderResult,
    audio: TranscriptionPricedAudio,
  ): Promise<{ costMicroUsd: number; costKnown: boolean }> {
    const isFree = provider === LOCAL_TRANSCRIPTION_PROVIDER;
    const rates = isFree ? null : await this.rates.findRates(provider, model);
    return {
      costMicroUsd: estimateChunkCostMicroUsd({ provider, result, ...audio }, rates),
      costKnown: isFree || rates !== null,
    };
  }

  async price(
    call: TranscriptionUnusableCall,
    audio: TranscriptionPricedAudio,
  ): Promise<TranscribeChunkFailedAttempt> {
    const cost = await this.estimate(call.provider, call.model, call.result, audio);
    return {
      provider: call.provider,
      model: call.model.length > 0 ? call.model : null,
      reason: call.reason,
      durationSeconds: measuredAudioSeconds(
        call.result.durationSeconds,
        holdAudioSeconds(audio.sizeBytes, audio.measuredSeconds),
      ),
      inputTokens: call.result.usage?.promptTokens ?? null,
      outputTokens: call.result.usage?.completionTokens ?? null,
      ...cost,
    };
  }

  /**
   * Books one unusable call of a user-metered walk. Never throws: a ledger that cannot be written
   * must not change what the user gets. The log line then keeps the figures.
   */
  async recordPlatformCost(
    surface: PaygSurface,
    call: TranscriptionUnusableCall,
    audio: TranscriptionPricedAudio,
  ): Promise<void> {
    let figures = `provider=${call.provider} model=${call.model} reason=${call.reason}`;
    try {
      const priced = await this.price(call, audio);
      const costMicroUsd = priced.costKnown ? priced.costMicroUsd : null;
      figures = `${figures} seconds=${String(priced.durationSeconds)} costMicroUsd=${String(costMicroUsd)}`;
      await this.ledger.create({
        surface,
        provider: call.provider,
        model: call.model,
        reason: call.reason,
        durationSeconds: priced.durationSeconds,
        inputTokens: priced.inputTokens,
        outputTokens: priced.outputTokens,
        costMicroUsd: costMicroUsd === null ? null : BigInt(costMicroUsd),
      });
      this.logger.log(`recordPlatformCost: surface=${surface} ${figures}`);
    } catch (error: unknown) {
      this.logger.error(
        `recordPlatformCost: not written surface=${surface} ${figures} — ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}
