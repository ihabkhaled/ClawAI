import { CachedSettingsReader } from '@claw/shared-settings';
import { DeepResearchPricePhase } from '@claw/shared-types';
import { Injectable, Logger } from '@nestjs/common';

import { DEEP_RESEARCH_CUTOVER_SETTING_KEY } from '../../deep-research-allowance/constants/deep-research-price-policy.constants';
import { deepResearchOptionPriceByLine } from '../../deep-research-allowance/settings/deep-research-option.settings';
import { SystemSettingService } from '../../system-settings/services/system-setting.service';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { type DeepResearchPublicRule, type PricingStageView } from '../types/pricing-stage.types';

/** Read only: it describes prices. It never changes a price, a limit or an entitlement. */
@Injectable()
export class PricingStageService {
  private readonly logger = new Logger(PricingStageService.name);

  constructor(
    private readonly tunables: CachedSettingsReader,
    private readonly systemSettings: SystemSettingService,
  ) {}

  async read(): Promise<PricingStageView> {
    return {
      notice: this.tunables.get(authSettingsRegistry.settings.pricingStageNoticeEnabled),
      deepResearchRule: await this.readDeepResearchRule(),
    };
  }

  /**
   * The cancel and option rules are only true once the older price rule is over, so nothing is said
   * before the cutover. A failed read says nothing either: a page never shows a guessed number.
   */
  private async readDeepResearchRule(): Promise<DeepResearchPublicRule | null> {
    const { settings } = authSettingsRegistry;
    try {
      const cutover = await this.systemSettings.find(DEEP_RESEARCH_CUTOVER_SETTING_KEY);
      return cutover === null
        ? null
        : {
            goodResultBps: this.tunables.get(settings.deepResearchOptionRefundThresholdBps),
            fullPriceBps: this.tunables.get(settings.deepResearchOptionFullPriceBps),
            deliveredBps: this.tunables.get(settings.deepResearchSuccessCoverageBps),
            limitMinMicroUsd: this.tunables.get(settings.deepResearchBudgetMinMicroUsd),
            limitMaxMicroUsd: this.tunables.get(settings.deepResearchBudgetMaxMicroUsd),
            optionsPriced: Object.values(deepResearchOptionPriceByLine).some(
              (price) => this.tunables.get(price) > 0,
            ),
            trialPrices:
              this.tunables.get(settings.deepResearchPricePhase) === DeepResearchPricePhase.TRIAL,
          };
    } catch {
      this.logger.warn('readDeepResearchRule: unreadable, the rule is left out');
      return null;
    }
  }
}
