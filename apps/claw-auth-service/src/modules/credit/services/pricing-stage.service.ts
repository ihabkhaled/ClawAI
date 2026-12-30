import { CachedSettingsReader } from '@claw/shared-settings';
import { Injectable, Logger } from '@nestjs/common';

import { DEEP_RESEARCH_CUTOVER_SETTING_KEY } from '../../deep-research-allowance/constants/deep-research-price-policy.constants';
import { SystemSettingService } from '../../system-settings/services/system-setting.service';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { type DeepResearchPublicRule, type PricingStageView } from '../types/pricing-stage.types';

/** Read only: these are words. It never changes a price, a limit or an entitlement. */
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
          };
    } catch {
      this.logger.warn('readDeepResearchRule: unreadable, the rule is left out');
      return null;
    }
  }
}
