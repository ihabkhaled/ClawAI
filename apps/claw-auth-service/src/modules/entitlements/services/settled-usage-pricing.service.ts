import { Injectable, Logger } from '@nestjs/common';
import { TokenUsageSource } from '@claw/shared-types';
import { calculateCostMicroUsd, toRawTokenBreakdown } from '@claw/shared-utilities';

import { ModelRateClient } from '../../credit/clients/model-rate.client';
import {
  isPricedPerUnit,
  isUsablePaygRate,
} from '../../credit/utilities/payg-classification.utility';
import { type SettledUsagePriceInput } from '../../quota/types/quota.types';

/**
 * What the provider charged the platform for one call that was settled through the plain quota
 * path (an administrator, or a plan with no credit hold). Record only: it moves no money and
 * changes nothing a user is charged or limited by. `null` when the model has no usable price, so
 * the row says "unknown" rather than "free".
 */
@Injectable()
export class SettledUsagePricingService {
  private readonly logger = new Logger(SettledUsagePricingService.name);

  constructor(private readonly rates: ModelRateClient) {}

  async price(input: SettledUsagePriceInput): Promise<bigint | null> {
    try {
      const rate = await this.rates.findRate(input.provider, input.model);
      if (rate === null || !isUsablePaygRate(rate)) {
        this.logger.warn(`price: no usable price for ${input.provider}/${input.model}`);
        return null;
      }
      const breakdown = toRawTokenBreakdown({
        promptTokens: input.inputTokens,
        completionTokens: input.outputTokens,
        totalTokens: input.inputTokens + input.outputTokens,
        cachedPromptTokens: input.cachedTokens ?? 0,
        ...(input.cacheWriteTokens === undefined
          ? {}
          : { cacheCreationPromptTokens: input.cacheWriteTokens }),
        reasoningTokens: input.reasoningTokens ?? 0,
        estimated: false,
        source: TokenUsageSource.NATIVE,
      });
      const cost = BigInt(calculateCostMicroUsd(breakdown, rate.rates));
      if (cost === 0n && isPricedPerUnit(rate.rates)) {
        // This path carries tokens only. A per-second, per-image or per-character model costs money that the
        // media hold records; writing 0 here would read as "free".
        this.logger.warn(
          `price: ${input.provider}/${input.model} is priced per unit and no units arrive here - cost unknown`,
        );
        return null;
      }
      return cost;
    } catch (error) {
      this.logger.warn(
        `price: failed for ${input.provider}/${input.model} - ${(error as Error).message}`,
      );
      return null;
    }
  }
}
