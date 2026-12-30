import type { CachedSettingsReader } from '@claw/shared-settings';

import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import type { DeepResearchLimits } from '../types/deep-research-limits.types';

/**
 * The daily charge limit and the top-ups allowed per job. The daily limit fails closed (null); the
 * top-up count falls back to its default.
 */
export function readDeepResearchLimits(reader: CachedSettingsReader): DeepResearchLimits {
  const { settings } = authSettingsRegistry;
  const maxExtensionsPerJob = reader.get(settings.deepResearchMaxExtensionsPerJob);
  try {
    const cap = reader.get(settings.deepResearchUserDailyChargeCapMicroUsd);
    return { dailyChargeCapMicroUsd: BigInt(cap), maxExtensionsPerJob };
  } catch {
    // The reader throws for this key until it has read the table once.
    return { dailyChargeCapMicroUsd: null, maxExtensionsPerJob };
  }
}
