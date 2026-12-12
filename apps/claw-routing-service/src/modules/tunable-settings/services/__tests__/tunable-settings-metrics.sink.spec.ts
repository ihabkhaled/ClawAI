import {
  SETTING_METRIC_INVALID,
  SETTING_METRIC_LOAD_FAILURES,
  SETTING_METRIC_STALE_SECONDS,
  SettingDanger,
} from '@claw/shared-settings';

import { routingSettingsRegistry } from '../../settings/routing.settings';
import { TunableSettingsMetricsSink } from '../tunable-settings-metrics.sink';

const PUSH_KEY = 'routing.semanticAnalyzerTimeoutMs';
const GRACE_KEY = 'routing.cbFailureThreshold';

describe('TunableSettingsMetricsSink', () => {
  it('counts invalid values per registry key and load failures, and keeps the raw snapshot', () => {
    const sink = new TunableSettingsMetricsSink();

    sink.increment(SETTING_METRIC_INVALID, { key: PUSH_KEY });
    sink.increment(SETTING_METRIC_INVALID, { key: PUSH_KEY });
    sink.increment(SETTING_METRIC_LOAD_FAILURES);
    sink.gauge(SETTING_METRIC_STALE_SECONDS, 12);

    expect(sink.invalidCounts().get(PUSH_KEY)).toBe(2);
    expect(sink.invalidCounts().get(GRACE_KEY)).toBe(0);
    expect(sink.loadFailureCount()).toBe(1);
    expect(sink.snapshot()).toEqual({
      counters: {
        [`${SETTING_METRIC_INVALID}{key="${PUSH_KEY}"}`]: 2,
        [SETTING_METRIC_LOAD_FAILURES]: 1,
      },
      gauges: { [SETTING_METRIC_STALE_SECONDS]: 12 },
    });
  });

  it('keeps every registry key present, and never writes a key the registry does not know', () => {
    const sink = new TunableSettingsMetricsSink();
    sink.increment(SETTING_METRIC_INVALID, { key: 'routing.notInTheRegistry' });
    sink.increment(SETTING_METRIC_INVALID);
    sink.increment('settings_some_future_counter');
    sink.recordChange('routing.notInTheRegistry');

    expect([...sink.invalidCounts().keys()]).toEqual([...routingSettingsRegistry.keys()]);
    expect([...sink.invalidCounts().values()].every((count) => count === 0)).toBe(true);
    expect(sink.changeCounts().every((entry) => entry.count === 0)).toBe(true);
  });

  it('counts a change under the danger level the registry holds for the key', () => {
    const sink = new TunableSettingsMetricsSink();

    sink.recordChange(GRACE_KEY);
    sink.recordChange(GRACE_KEY);
    sink.recordChange(PUSH_KEY);

    const byKey = new Map(sink.changeCounts().map((entry) => [entry.key, entry]));
    expect(byKey.get(GRACE_KEY)).toEqual({
      key: GRACE_KEY,
      danger: SettingDanger.Dangerous,
      count: 2,
    });
    expect(byKey.get(PUSH_KEY)).toEqual({ key: PUSH_KEY, danger: SettingDanger.Caution, count: 1 });
    expect(byKey.size).toBe(routingSettingsRegistry.keys().length);
  });
});
