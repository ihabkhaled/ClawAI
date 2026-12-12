import {
  SETTING_METRIC_INVALID,
  SETTING_METRIC_LOAD_FAILURES,
  SETTING_METRIC_STALE_SECONDS,
} from '@claw/shared-settings';

import { buildOptions } from '../../__tests__/support/module-options.helper';
import { TunableSettingsMetricsSink } from '../tunable-settings-metrics.sink';

const sink = () => new TunableSettingsMetricsSink(buildOptions());

describe('TunableSettingsMetricsSink', () => {
  it('counts invalid values per registry key and keeps a zero for a key that never broke', () => {
    const metrics = sink();
    metrics.increment(SETTING_METRIC_INVALID, { key: 'demo.limit' });
    metrics.increment(SETTING_METRIC_INVALID, { key: 'demo.limit' });

    expect(metrics.invalidCounts().get('demo.limit')).toBe(2);
    expect(metrics.invalidCounts().get('demo.ceiling')).toBe(0);
    expect([...metrics.invalidCounts().keys()].sort()).toEqual([
      'demo.ceiling',
      'demo.limit',
      'demo.tokenWindow',
    ]);
  });

  it('counts load failures', () => {
    const metrics = sink();
    metrics.increment(SETTING_METRIC_LOAD_FAILURES);
    metrics.increment(SETTING_METRIC_LOAD_FAILURES);
    expect(metrics.loadFailureCount()).toBe(2);
  });

  it('counts an invalid event that has no key label under the empty key, never throws', () => {
    const metrics = sink();
    metrics.increment(SETTING_METRIC_INVALID);
    expect(metrics.invalidCounts().get('')).toBeUndefined();
    expect(metrics.snapshot().counters[SETTING_METRIC_INVALID]).toBe(1);
  });

  it('keeps gauges and a snapshot of the counters', () => {
    const metrics = sink();
    metrics.gauge(SETTING_METRIC_STALE_SECONDS, 12);
    metrics.increment(SETTING_METRIC_INVALID, { key: 'demo.limit' });

    expect(metrics.snapshot()).toEqual({
      counters: { [`${SETTING_METRIC_INVALID}{key="demo.limit"}`]: 1 },
      gauges: { [SETTING_METRIC_STALE_SECONDS]: 12 },
    });
  });

  it('counts admin changes with the key danger level from the registry, zero for an untouched key', () => {
    const metrics = sink();
    metrics.recordChange('demo.ceiling');
    metrics.recordChange('demo.ceiling');

    expect(metrics.changeCounts()).toEqual([
      { key: 'demo.limit', danger: 'none', count: 0 },
      { key: 'demo.ceiling', danger: 'dangerous', count: 2 },
      { key: 'demo.tokenWindow', danger: 'none', count: 0 },
    ]);
  });
});
