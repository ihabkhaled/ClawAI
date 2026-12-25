import { Injectable } from '@nestjs/common';

import { HighlightModelRateClient } from '../clients/highlight-model-rate.client';
import { highlightCallMaxMicroUsd } from '../utilities/highlight-call-cost.utility';
import type { HighlightCallPricingPort } from '../../contracts/ports/highlight-call-pricing.port';
import type {
  HighlightCallSize,
  HighlightModelRate,
} from '../../contracts/types/highlight-pricing.types';

/** One pricing rule for the spend check, admission and the estimate. */
@Injectable()
export class HighlightCallPricingService implements HighlightCallPricingPort {
  constructor(private readonly rates: HighlightModelRateClient) {}

  rateFor(provider: string, model: string): Promise<HighlightModelRate | null> {
    return this.rates.find(provider, model);
  }

  primeRates(
    models: ReadonlyArray<{ readonly provider: string; readonly model: string }>,
  ): Promise<void> {
    return this.rates.prime(models);
  }

  maxCallMicroUsd(rate: HighlightModelRate, size: HighlightCallSize): bigint {
    return highlightCallMaxMicroUsd(rate, size);
  }
}
