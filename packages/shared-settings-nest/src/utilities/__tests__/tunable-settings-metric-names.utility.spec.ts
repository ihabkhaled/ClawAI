import { buildSettingsMetricNames } from '../tunable-settings-metric-names.utility';

describe('buildSettingsMetricNames', () => {
  it('writes the names the alert rules already match, from the injected prefix', () => {
    expect(buildSettingsMetricNames('claw_payment')).toEqual({
      invalid: 'claw_payment_settings_invalid_total',
      invalidKeys: 'claw_payment_settings_invalid_keys',
      loadFailures: 'claw_payment_settings_load_failures_total',
      staleSeconds: 'claw_payment_settings_stale_seconds',
      changes: 'claw_payment_settings_changes_total',
      loadedInfo: 'claw_payment_settings_loaded_info',
      loadedRows: 'claw_payment_settings_loaded_rows',
      loadedMaxVersion: 'claw_payment_settings_loaded_max_version',
      loadedTimestamp: 'claw_payment_settings_loaded_timestamp_seconds',
    });
  });

  it('carries a different prefix into every name', () => {
    const names = Object.values(buildSettingsMetricNames('claw_threads'));
    expect(names.every((name) => name.startsWith('claw_threads_settings_'))).toBe(true);
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(['', 'Claw_payment', '1claw', 'claw-payment', 'claw payment', 'claw{x="1"}'])(
    'refuses the prefix %j that Prometheus would reject',
    (prefix) => {
      expect(() => buildSettingsMetricNames(prefix)).toThrow(/not a valid Prometheus/u);
    },
  );
});
