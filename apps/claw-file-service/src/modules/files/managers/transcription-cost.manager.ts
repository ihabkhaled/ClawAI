import { Injectable, Logger } from '@nestjs/common';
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
import {
  holdAudioSeconds,
  isPerSecondPricedProvider,
  settledAudioSeconds,
} from '../utilities/transcription-payg.utility';

/**
 * What the PLATFORM pays for a provider call. One pricing for both payers: the chunk route sends
 * the figure to its caller (live-service books it), and on the user-metered paths, where the hold of
 * an unusable answer is released, it is booked here in `transcription_platform_costs`. A chunk whose
 * caller has left is booked here too. Never a user charge: the PAYG meter owns those.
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
    // A per-second call whose length nothing measured has no known cost: never the worst case.
    const isMeasured =
      !isPerSecondPricedProvider(provider, model) ||
      settledAudioSeconds(result, audio.measuredSeconds) !== undefined;
    return {
      costMicroUsd: estimateChunkCostMicroUsd({ provider, model, result, ...audio }, rates),
      costKnown: isFree || (rates !== null && isMeasured),
    };
  }

  /**
   * The audio seconds the ledger row shows. A per-second call shows only what was measured (its cost
   * is unknown otherwise); a token-priced one, priced on tokens, may show the size-derived bound.
   */
  private ledgerSeconds(call: TranscriptionUnusableCall, audio: TranscriptionPricedAudio): number {
    const measured = settledAudioSeconds(call.result, audio.measuredSeconds);
    if (measured !== undefined) {
      return measured;
    }
    return isPerSecondPricedProvider(call.provider, call.model)
      ? 0
      : holdAudioSeconds(audio.sizeBytes, audio.measuredSeconds);
  }

  /** Whether a rate card is on file for this call: LOCAL is free, an unreadable or unpriced one is not. */
  async isPriced(provider: string, model: string): Promise<boolean> {
    return (
      provider === LOCAL_TRANSCRIPTION_PROVIDER ||
      (await this.rates.findRates(provider, model)) !== null
    );
  }

  async price(
    call: TranscriptionUnusableCall,
    audio: TranscriptionPricedAudio,
  ): Promise<TranscribeChunkFailedAttempt> {
    const cost = await this.estimate(call.provider, call.model, call.result, audio);
    const isEstimate = call.estimated === true;
    return {
      provider: call.provider,
      model: call.model.length > 0 ? call.model : null,
      reason: call.reason,
      durationSeconds: this.ledgerSeconds(call, audio),
      // A call that never answered reported no tokens: only its cost bound is an estimate.
      inputTokens: isEstimate ? null : (call.result.usage?.promptTokens ?? null),
      outputTokens: isEstimate ? null : (call.result.usage?.completionTokens ?? null),
      ...cost,
      estimated: isEstimate,
    };
  }

  /**
   * Books one call here, in this service's ledger: an unusable call of a user-metered walk, or any
   * call of a chunk whose caller left. Never throws: a ledger that cannot be written
   * must not change what the user gets. The log line then keeps the figures.
   */
  async recordPlatformCost(
    /** A PAYG surface name, or a platform-only surface such as `RESEARCH_MEDIA` (ADR-251). */
    surface: string,
    call: TranscriptionUnusableCall,
    audio: TranscriptionPricedAudio,
  ): Promise<void> {
    let figures = `provider=${call.provider} model=${call.model} reason=${call.reason}`;
    try {
      const priced = await this.price(call, audio);
      const costMicroUsd = priced.costKnown ? priced.costMicroUsd : null;
      figures = `${figures} seconds=${String(priced.durationSeconds)} costMicroUsd=${String(costMicroUsd)} estimated=${String(priced.estimated)}`;
      await this.ledger.create({
        surface,
        provider: call.provider,
        model: call.model,
        reason: call.reason,
        durationSeconds: priced.durationSeconds,
        inputTokens: priced.inputTokens,
        outputTokens: priced.outputTokens,
        costMicroUsd: costMicroUsd === null ? null : BigInt(costMicroUsd),
        estimated: priced.estimated,
      });
      this.logger.log(`recordPlatformCost: surface=${surface} ${figures}`);
    } catch (error: unknown) {
      this.logger.error(
        `recordPlatformCost: not written surface=${surface} ${figures} — ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}
