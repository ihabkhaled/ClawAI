import { Injectable } from '@nestjs/common';
import type { SettingsMetricLabels, SettingsMetricsSink } from '@claw/shared-settings';

import type { TunableSettingsMetricSnapshot } from '../types/tunable-settings.types';

/**
 * Process-local counters and gauges of the cached reader (`settings_invalid{key}`, `settings_load_failures`,
 * `settings_stale_seconds`). The reader also logs every one of these events, so nothing is silent; exposing
 * them on `GET /metrics` needs a gauge type the shared meter does not have yet, so they are held here for a
 * health read and for tests. The label is a registry key, a closed set.
 */
@Injectable()
export class TunableSettingsMetricsSink implements SettingsMetricsSink {
  private readonly counters = new Map<string, number>();
  private readonly gauges = new Map<string, number>();

  increment(name: string, labels?: SettingsMetricLabels): void {
    const series = labels?.['key'] === undefined ? name : `${name}{key="${labels['key']}"}`;
    this.counters.set(series, (this.counters.get(series) ?? 0) + 1);
  }

  gauge(name: string, value: number): void {
    this.gauges.set(name, value);
  }

  snapshot(): TunableSettingsMetricSnapshot {
    return {
      counters: Object.fromEntries(this.counters),
      gauges: Object.fromEntries(this.gauges),
    };
  }
}
