import { type CachedSettingsReader } from '@claw/shared-settings';

import { PlanFeatureKey } from '../../../generated/prisma';
import { type FeatureRuleValues } from '../../plans/types/feature-rule-values.types';
import { toDailyCountRule } from '../../plans/utilities/daily-count-rule.utility';
import { fileQuotaSettingDefinitions } from '../settings/file-quota.settings';

/** The rule of a plan that has none for a file feature; null for every other feature. */
export function defaultFileRule(
  reader: CachedSettingsReader,
  feature: PlanFeatureKey,
): FeatureRuleValues | null {
  const { fileGenerationsPerDayDefault, fileTransformsPerDayDefault } = fileQuotaSettingDefinitions;
  if (feature === PlanFeatureKey.FILE_TRANSFORM) {
    return toDailyCountRule(reader.get(fileTransformsPerDayDefault));
  }
  if (feature === PlanFeatureKey.FILE_GENERATION) {
    return toDailyCountRule(reader.get(fileGenerationsPerDayDefault));
  }
  return null;
}
