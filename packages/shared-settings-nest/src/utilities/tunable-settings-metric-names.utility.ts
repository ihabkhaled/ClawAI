import { TUNABLE_SETTINGS_METRIC_PREFIX_PATTERN } from '../constants/tunable-settings.constants';
import type { TunableSettingsMetricNames } from '../types/tunable-settings.types';

/**
 * The series one service writes on `GET /api/v1/metrics`, from its prefix (`claw_payment`). The only labels are
 * a registry key, the key's danger level and the loaded-table fingerprint; a value of a setting is never a
 * label, a sample or a log field (rules/19, rule 76). Throws at boot for a prefix Prometheus would reject.
 */
export function buildSettingsMetricNames(prefix: string): TunableSettingsMetricNames {
  if (!TUNABLE_SETTINGS_METRIC_PREFIX_PATTERN.test(prefix)) {
    throw new Error(`Settings metric prefix "${prefix}" is not a valid Prometheus name part`);
  }
  const base = `${prefix}_settings`;
  return {
    invalid: `${base}_invalid_total`,
    invalidKeys: `${base}_invalid_keys`,
    loadFailures: `${base}_load_failures_total`,
    staleSeconds: `${base}_stale_seconds`,
    changes: `${base}_changes_total`,
    loadedInfo: `${base}_loaded_info`,
    loadedRows: `${base}_loaded_rows`,
    loadedMaxVersion: `${base}_loaded_max_version`,
    loadedTimestamp: `${base}_loaded_timestamp_seconds`,
  };
}
