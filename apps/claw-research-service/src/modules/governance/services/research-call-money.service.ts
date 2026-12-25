import { Injectable, Logger } from '@nestjs/common';
import { RESEARCH_UNPRICED_MODEL } from '@claw/shared-constants';
import { type PaygHold, PaygMeter } from '@claw/shared-entitlements';
import { PaygSurface } from '@claw/shared-types';

import { modelOfCall, moneyRefusalOf } from '../../../common/utilities/research-call-money.utility';
import type {
  ResearchCallHold,
  ResearchCallPrice,
  ReservedResearchFeature,
} from '../../../common/types/research-usage.types';
import { RESEARCH_FREE_WHEN_UNPRICED_KINDS } from '../../../common/constants/research-usage.constants';
import { ResearchGovernanceSettingsService } from './research-governance-settings.service';
import { ResearchSpendService } from './research-spend.service';

/**
 * The money behind ONE search or page read. auth-service holds it only once the user's monthly money
 * limit is reached, from bought credit; below the limit the plan covers it and nothing is held. Asked on
 * every network call, never once per run.
 */
@Injectable()
export class ResearchCallMoneyService {
  private readonly logger = new Logger(ResearchCallMoneyService.name);

  constructor(
    private readonly payg: PaygMeter,
    private readonly settings: ResearchGovernanceSettingsService,
    private readonly spend: ResearchSpendService,
  ) {}

  /** Null when nothing is held. Throws when the call may not be made. */
  async hold(
    userId: string,
    feature: ReservedResearchFeature,
    requestId: string,
    provider?: ResearchCallPrice,
  ): Promise<ResearchCallHold | null> {
    const price = await this.priceOf(feature, provider);
    if (price === 0) return null;
    if (price === null) {
      this.logger.warn(`no stored price for search provider kind=${String(provider?.kind)}`);
    }
    const priceMicroUsd = price ?? 0;
    const hold = await this.reserve(userId, {
      requestId: `research:${requestId}`,
      model: price === null ? RESEARCH_UNPRICED_MODEL : modelOfCall(feature),
      fixedCostMicroUsd: priceMicroUsd,
    });
    return hold.metered ? { userId, hold, priceMicroUsd } : null;
  }

  /** Charged when the call delivered, given back when it did not. PaygMeter never throws here. */
  async settle(held: ResearchCallHold, delivered: boolean): Promise<void> {
    if (!delivered) {
      await this.payg.release(held.hold, 'PROVIDER_ERROR');
      return;
    }
    // Said before any wait: paid from credit, so it is left out of the cost recorded toward the limit.
    this.spend.notePaid(held.userId, held.priceMicroUsd);
    await this.payg.finalize(
      held.hold,
      { promptTokens: 0, completionTokens: 0, cachedPromptTokens: 0, reasoningTokens: 0 },
      { fixedCostMicroUsd: held.priceMicroUsd },
    );
  }

  private async priceOf(
    feature: ReservedResearchFeature,
    provider: ResearchCallPrice | undefined,
  ): Promise<number | null> {
    const { unitCosts } = (await this.settings.current()).settings;
    if (provider !== undefined) {
      const stored = provider.costMicroUsdPerCall ?? unitCosts.search[provider.kind];
      return stored ?? (RESEARCH_FREE_WHEN_UNPRICED_KINDS.has(provider.kind) ? 0 : null);
    }
    if (feature === 'WEB_SEARCH') return unitCosts.platformCall;
    return feature === 'WEB_FETCH' ? unitCosts.pageFetch : unitCosts.pageExtract;
  }

  private async reserve(
    userId: string,
    call: { requestId: string; model: string; fixedCostMicroUsd: number },
  ): Promise<PaygHold> {
    try {
      return await this.payg.reserve({
        userId,
        ...call,
        provider: 'RESEARCH',
        surface: PaygSurface.RESEARCH,
        promptTokens: 0,
        requestedMaxOutputTokens: 1,
      });
    } catch (error) {
      throw moneyRefusalOf(error);
    }
  }
}
