import { Injectable } from '@nestjs/common';
import { HighlightErrorCode, type HighlightModelAdmissionView } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import type { EstimatePort } from '../../contracts/ports/highlight-estimate.port';
import type {
  HighlightEstimate,
  HighlightEstimateInput,
} from '../../contracts/types/highlight-charge.types';
import { highlightEstimate } from '../utilities/highlight-estimate.utility';
import { highlightPlatformRatesOf } from '../utilities/highlight-platform-rates.utility';
import { HighlightCallPricingService } from './highlight-call-pricing.service';
import type {
  HighlightModelRate,
  HighlightPlatformRates,
} from '../../contracts/types/highlight-pricing.types';

/** EstimatePort (HIGHLIGHT_ESTIMATE_PORT). Returns amounts only, never a rate. */
@Injectable()
export class HighlightEstimateService implements EstimatePort {
  constructor(private readonly pricing: HighlightCallPricingService) {}

  async estimate(input: HighlightEstimateInput): Promise<HighlightEstimate> {
    const rates = await Promise.all(input.picks.map((pick) => this.rateOf(pick)));
    return highlightEstimate(input, rates, await this.platformRates(input.policy));
  }

  /** The first model of each platform chain the estimate's platform lines use (see `highlightPlatformRatesOf`). */
  private platformRates(policy: HighlightEstimateInput['policy']): Promise<HighlightPlatformRates> {
    return highlightPlatformRatesOf(policy.platformModelChains, (connector, model) =>
      this.pricing.rateFor(connector, model),
    );
  }

  /** A refused or unpriced pick has no honest price: refused, never estimated as free. */
  private async rateOf(pick: HighlightModelAdmissionView): Promise<HighlightModelRate> {
    if (pick.refusal !== null) throw new HighlightError(pick.refusal);
    const rate = await this.pricing.rateFor(pick.provider, pick.model);
    if (rate === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_MODEL_CHECK_UNAVAILABLE);
    }
    if (!rate.isPriced || rate.isFallbackRate) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED);
    }
    return rate;
  }
}
