import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { CachedSettingsReader, type SettingsLoadedVersion } from '@claw/shared-settings';

import { SETTINGS_METRIC_HELP as HELP } from '../constants/tunable-settings-metrics.constants';
import {
  TUNABLE_SETTINGS_METRICS_REGISTRAR,
  TUNABLE_SETTINGS_OPTIONS,
} from '../constants/tunable-settings-tokens.constants';
import { TUNABLE_SETTINGS_MS_PER_SECOND } from '../constants/tunable-settings.constants';
import type {
  TunableSettingsMetricsRegistrar,
  TunableSettingsModuleOptions,
} from '../types/tunable-settings-module.types';
import type { TunableSettingsMetricNames } from '../types/tunable-settings.types';
import { renderMetricFamily } from '../utilities/tunable-settings-metric-family.utility';
import { buildSettingsMetricNames } from '../utilities/tunable-settings-metric-names.utility';
import { TunableSettingsMetricsSink } from './tunable-settings-metrics.sink';

/**
 * Writes the settings registry's health on the service's scrape (`GET /api/v1/metrics`, internal only): the
 * reader's invalid and load-failure counters, the staleness and the invalid-key count as gauges read at
 * scrape time, the admin change counter by key and danger level, and the loaded table's version and
 * fingerprint so replicas can be compared. Every label is a registry key, a danger level or the fingerprint
 * hash; a setting's value is never written (rules/19, rule 76). A failure here never fails the scrape.
 * The series names carry the service's own prefix: `claw_<service>_settings_*`.
 */
@Injectable()
export class TunableSettingsMetricsExporter implements OnModuleInit {
  private readonly logger = new Logger(TunableSettingsMetricsExporter.name);
  private readonly names: TunableSettingsMetricNames;

  constructor(
    private readonly sink: TunableSettingsMetricsSink,
    private readonly reader: CachedSettingsReader,
    @Inject(TUNABLE_SETTINGS_METRICS_REGISTRAR)
    private readonly registrar: TunableSettingsMetricsRegistrar,
    @Inject(TUNABLE_SETTINGS_OPTIONS) options: TunableSettingsModuleOptions,
  ) {
    this.names = buildSettingsMetricNames(options.metrics.prefix);
  }

  onModuleInit(): void {
    this.registrar.registerSection(() => this.render());
  }

  render(): string {
    try {
      const loaded = this.reader.loadedVersion();
      const lines = [
        ...this.counterLines(),
        ...this.gaugeLines(loaded),
        ...this.loadedLines(loaded),
      ];
      return `${lines.join('\n')}\n`;
    } catch (error: unknown) {
      this.logger.warn(
        `render: unavailable - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return '';
    }
  }

  private counterLines(): string[] {
    const invalid = [...this.sink.invalidCounts()].map(([key, value]) => ({
      labels: { key },
      value,
    }));
    const changes = this.sink.changeCounts().map(({ key, danger, count }) => ({
      labels: { key, danger },
      value: count,
    }));
    return [
      ...renderMetricFamily(this.names.invalid, 'counter', HELP.invalid, invalid),
      ...renderMetricFamily(this.names.loadFailures, 'counter', HELP.loadFailures, [
        { value: this.sink.loadFailureCount() },
      ]),
      ...renderMetricFamily(this.names.changes, 'counter', HELP.changes, changes),
    ];
  }

  private gaugeLines(loaded: SettingsLoadedVersion): string[] {
    return [
      ...renderMetricFamily(this.names.staleSeconds, 'gauge', HELP.staleSeconds, [
        { value: loaded.staleSeconds },
      ]),
      ...renderMetricFamily(this.names.invalidKeys, 'gauge', HELP.invalidKeys, [
        { value: loaded.invalidKeys.length },
      ]),
      ...renderMetricFamily(this.names.loadedRows, 'gauge', HELP.loadedRows, [
        { value: loaded.rowCount },
      ]),
      ...renderMetricFamily(this.names.loadedMaxVersion, 'gauge', HELP.loadedMaxVersion, [
        { value: loaded.maxVersion },
      ]),
    ];
  }

  /** The time and fingerprint of the last load; nothing before the table has loaded once. */
  private loadedLines(loaded: SettingsLoadedVersion): string[] {
    if (loaded.loadedAt === null) {
      return [];
    }
    return [
      ...renderMetricFamily(this.names.loadedTimestamp, 'gauge', HELP.loadedTimestamp, [
        { value: loaded.loadedAt / TUNABLE_SETTINGS_MS_PER_SECOND },
      ]),
      ...renderMetricFamily(this.names.loadedInfo, 'gauge', HELP.loadedInfo, [
        { labels: { fingerprint: loaded.fingerprint }, value: 1 },
      ]),
    ];
  }
}
