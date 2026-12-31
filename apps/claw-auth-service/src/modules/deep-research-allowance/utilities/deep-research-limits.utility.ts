import type { CachedSettingsReader } from '@claw/shared-settings';

import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import type { DeepResearchLimits } from '../types/deep-research-limits.types';

/**
 * The daily charge limit, the largest budget and what a top-up may be. The first two fail closed (null); the
 * top-up count and the smallest top-up fall back to their defaults.
 */
export function readDeepResearchLimits(reader: CachedSettingsReader): DeepResearchLimits {
  const { settings } = authSettingsRegistry;
  const topUps = {
    maxExtensionsPerJob: reader.get(settings.deepResearchMaxExtensionsPerJob),
    minTopUpMicroUsd: BigInt(reader.get(settings.deepResearchTopUpMinMicroUsd)),
  };
  try {
    return {
      ...topUps,
      dailyChargeCapMicroUsd: BigInt(reader.get(settings.deepResearchUserDailyChargeCapMicroUsd)),
      maxBudgetMicroUsd: BigInt(reader.get(settings.deepResearchBudgetMaxMicroUsd)),
    };
  } catch {
    // The reader throws for these keys until it has read the table once.
    return { ...topUps, dailyChargeCapMicroUsd: null, maxBudgetMicroUsd: null };
  }
}
