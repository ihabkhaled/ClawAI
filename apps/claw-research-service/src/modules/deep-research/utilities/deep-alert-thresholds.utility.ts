import type { CachedSettingsReader } from '@claw/shared-settings';

import { deepAlertSettings } from '../../tunable-settings/settings/deep-alerts.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import type { DeepAlertThresholds } from '../types/deep-dashboard.types';

/** The `research.deepAlerts.*` values as the registry holds them; a missing reader serves the defaults. */
export function readDeepAlertThresholds(reader?: CachedSettingsReader): DeepAlertThresholds {
  return {
    stuckAfterMinutes: readResearchSetting(reader, deepAlertSettings.alertStuckAfterMinutes),
    overspendTolerancePercent: readResearchSetting(
      reader,
      deepAlertSettings.alertOverspendTolerancePercent,
    ),
    successLinePercent: readResearchSetting(reader, deepAlertSettings.alertSuccessLinePercent),
    windowHours: readResearchSetting(reader, deepAlertSettings.alertWindowHours),
  };
}
