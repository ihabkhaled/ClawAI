import { Inject, Injectable } from '@nestjs/common';
import {
  SETTING_METRIC_INVALID,
  SETTING_METRIC_LOAD_FAILURES,
  type SettingsMetricLabels,
  type SettingsMetricsSink,
} from '@claw/shared-settings';

import { TUNABLE_SETTINGS_OPTIONS } from '../constants/tunable-settings-tokens.constants';
import type { TunableSettingsModuleOptions } from '../types/tunable-settings-module.types';
import type {
  TunableSettingsChangeCount,
  TunableSettingsMetricSnapshot,
} from '../types/tunable-settings.types';

/**
 * Process-local counters of the cached reader (`settings_invalid{key}`, `settings_load_failures`) and of the
 * admin changes (`settings_changes_total{key,danger}`), kept per replica; `TunableSettingsMetricsExporter`
 * writes them, with the gauges read from the reader, on `GET /api/v1/metrics`. The label of every series is
 * a registry key, a closed set: only registry keys are ever written out, so the series count cannot grow at
 * runtime. Nothing here ever receives a setting value.
 */
@Injectable()
export class TunableSettingsMetricsSink implements SettingsMetricsSink {
  private readonly counters = new Map<string, number>();
  private readonly gauges = new Map<string, number>();
  private readonly invalid = new Map<string, number>();
  private readonly changes = new Map<string, number>();
  private loadFailures = 0;

  constructor(
    @Inject(TUNABLE_SETTINGS_OPTIONS) private readonly options: TunableSettingsModuleOptions,
  ) {}

  increment(name: string, labels?: SettingsMetricLabels): void {
    const key = labels?.['key'];
    const series = key === undefined ? name : `${name}{key="${key}"}`;
    this.counters.set(series, (this.counters.get(series) ?? 0) + 1);
    if (name === SETTING_METRIC_LOAD_FAILURES) {
      this.loadFailures += 1;
    } else if (name === SETTING_METRIC_INVALID) {
      this.bump(this.invalid, key ?? '');
    }
  }

  gauge(name: string, value: number): void {
    this.gauges.set(name, value);
  }

  /** One successful update or reset of `key`; the danger level is the registry's, never the caller's. */
  recordChange(key: string): void {
    this.bump(this.changes, key);
  }

  snapshot(): TunableSettingsMetricSnapshot {
    return {
      counters: Object.fromEntries(this.counters),
      gauges: Object.fromEntries(this.gauges),
    };
  }

  /** Invalid-value events per registry key, zero for a key that never broke. */
  invalidCounts(): ReadonlyMap<string, number> {
    return new Map(this.options.registry.keys().map((key) => [key, this.invalid.get(key) ?? 0]));
  }

  loadFailureCount(): number {
    return this.loadFailures;
  }

  /** Changes per registry key with the key's danger level, zero for a key never changed on this replica. */
  changeCounts(): TunableSettingsChangeCount[] {
    return this.options.registry.definitions.map((definition) => ({
      key: definition.key,
      danger: definition.danger,
      count: this.changes.get(definition.key) ?? 0,
    }));
  }

  private bump(target: Map<string, number>, key: string): void {
    target.set(key, (target.get(key) ?? 0) + 1);
  }
}
