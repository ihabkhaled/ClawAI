import { SETTINGS_METRIC_NAMES } from '../tunable-settings-metrics.constants';

// The alert rules (infra/prometheus) read these names: a renamed series would turn every rule into one that can
// never fire, with no error anywhere. The names are pinned here so a rename is a visible, deliberate change.
describe('settings registry metric names', () => {
  it('all sit under the chat prefix so they cannot collide with another service on the shared scrape', () => {
    for (const name of Object.values(SETTINGS_METRIC_NAMES)) {
      expect(name.startsWith('claw_chat_settings_')).toBe(true);
    }
  });

  it('pins the nine series the dashboards and alert rules read', () => {
    expect(Object.values(SETTINGS_METRIC_NAMES).sort()).toEqual([
      'claw_chat_settings_changes_total',
      'claw_chat_settings_invalid_keys',
      'claw_chat_settings_invalid_total',
      'claw_chat_settings_load_failures_total',
      'claw_chat_settings_loaded_info',
      'claw_chat_settings_loaded_max_version',
      'claw_chat_settings_loaded_rows',
      'claw_chat_settings_loaded_timestamp_seconds',
      'claw_chat_settings_stale_seconds',
    ]);
  });
});
