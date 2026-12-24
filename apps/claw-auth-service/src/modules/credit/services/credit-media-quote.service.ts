import { Injectable, Logger } from '@nestjs/common';
import { calculateCostMicroUsd, toRawTokenBreakdown } from '@claw/shared-utilities';
import { TokenUsageSource } from '@claw/shared-types';
import { CachedSettingsReader } from '@claw/shared-settings';

import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { ModelRateClient } from '../clients/model-rate.client';
import { type CreditMediaQuoteDto } from '../dto/credit-media-quote.dto';
import {
  type CreditMediaQuoteItem,
  type CreditMediaQuoteResult,
} from '../types/credit-media-quote.types';
import { chargeWithMediaMargin, isMediaMarginCall } from '../utilities/media-margin.utility';
import { isUsablePaygRate } from '../utilities/payg-classification.utility';

/**
 * What a list of counted media units would charge, before anything is held.
 *
 * It prices with the same rate rows and the same margin function as the hold and the settlement
 * (`media-margin.utility.ts`), so a price shown before Start is the price the hold is sized on and
 * no second margin exists anywhere. It moves no money and answers the charge only: never a vendor
 * price, never the margin. A model or size with no usable price row is UNPRICED, never free.
 */
@Injectable()
export class CreditMediaQuoteService {
  private readonly logger = new Logger(CreditMediaQuoteService.name);

  constructor(
    private readonly rates: ModelRateClient,
    private readonly tunables: CachedSettingsReader,
  ) {}

  async quote(dto: CreditMediaQuoteDto): Promise<CreditMediaQuoteResult> {
    const marginBps = this.tunables.get(authSettingsRegistry.settings.mediaMarginBps);
    const items: CreditMediaQuoteItem[] = [];
    for (const wanted of dto.items) {
      const rate = await this.rates.findRate(wanted.provider, wanted.model);
      if (rate === null || !isUsablePaygRate(rate)) {
        this.logger.warn(`quote: no usable price for ${wanted.provider}/${wanted.model}`);
        items.push({ status: 'UNPRICED' });
        continue;
      }
      const breakdown = toRawTokenBreakdown(
        {
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          cachedPromptTokens: 0,
          reasoningTokens: 0,
          estimated: false,
          source: TokenUsageSource.NATIVE,
        },
        {
          toolCalls: 0,
          searchCalls: 0,
          imageUnits: wanted.imageUnits,
          audioSeconds: 0,
          ttsCharacters: wanted.ttsCharacters,
          videoSeconds: wanted.videoSeconds,
        },
      );
      const vendor = BigInt(calculateCostMicroUsd(breakdown, rate.rates));
      const charge = isMediaMarginCall(wanted) ? chargeWithMediaMargin(vendor, marginBps) : vendor;
      items.push(
        charge > BigInt(Number.MAX_SAFE_INTEGER)
          ? { status: 'UNPRICED' }
          : { status: 'PRICED', chargeMicroUsd: Number(charge) },
      );
    }
    const allPriced = items.every((item) => item.status === 'PRICED');
    const total = items.reduce(
      (sum, item) => (item.status === 'PRICED' ? sum + BigInt(item.chargeMicroUsd) : sum),
      0n,
    );
    return {
      items,
      totalMicroUsd:
        total > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(total),
      allPriced: allPriced && total <= BigInt(Number.MAX_SAFE_INTEGER),
    };
  }
}
