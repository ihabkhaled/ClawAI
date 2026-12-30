import { type CachedSettingsReader } from '@claw/shared-settings';

import { deepResearchRetentionByPlan } from '../settings/deep-research-retention.settings';
import type { DeepResearchStartPlan } from '../types/deep-research-start-policy.types';

/**
 * Days a report of a job started on this plan is kept: the number set on the plan, else the setting of that system
 * plan; 0 = never deleted. Null when neither says anything, so research-service's platform-wide number applies.
 */
export function reportRetentionDaysOf(
  plan: DeepResearchStartPlan | null,
  tunables: CachedSettingsReader,
): number | null {
  if (plan === null) return null;
  const own = plan.deepResearchRetentionDays;
  if (own !== undefined && own !== null) return own;
  const setting = Object.entries(deepResearchRetentionByPlan).find(([slug]) => slug === plan.slug);
  return setting === undefined ? null : tunables.get(setting[1]);
}
