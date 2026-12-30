import type { CachedSettingsReader } from '@claw/shared-settings';

import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import type { DeepResearchPriceRule } from '../types/deep-research-price-rule.types';
import { toDeepResearchPriceTerms } from './deep-research-price-policy.utility';

/**
 * The price rule in force, or null when a new paid job must be refused: the terms do not pass
 * `toDeepResearchPriceTerms` (the margin is not set), or the settings have never been readable.
 */
export function readDeepResearchPriceRule(
  reader: CachedSettingsReader,
): DeepResearchPriceRule | null {
  const { settings } = authSettingsRegistry;
  try {
    const terms = toDeepResearchPriceTerms({
      grossMarginBps: reader.get(settings.deepResearchGrossMarginBps),
      optionGoodResultBps: reader.get(settings.deepResearchOptionRefundThresholdBps),
      optionFullPriceBps: reader.get(settings.deepResearchOptionFullPriceBps),
    });
    return terms === null
      ? null
      : { ...terms, successCoverageBps: reader.get(settings.deepResearchSuccessCoverageBps) };
  } catch {
    // Every key here fails closed: the reader throws until it has read the table once.
    return null;
  }
}
