import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { escapeMetricLabelValue } from '@claw/shared-utilities';

import { SETTINGS_METRIC_NAMES as NAMES } from '../constants/tunable-settings-metrics.constants';
import { ChatMediaMetricsService } from '../../metrics/services/chat-media-metrics.service';
import { TunableSettingsMetricsSink } from './tunable-settings-metrics.sink';

const MS_PER_SECOND = 1000;

type Sample = { labels?: Record<string, string>; value: number };

/**
 * Writes the settings registry's health on the chat scrape (`GET /api/v1/metrics`, internal only): the
 * reader's invalid and load-failure counters, the staleness and the invalid-key count as gauges read at
 * scrape time, the admin change counter by key and danger level, and the loaded table's version and
 * fingerprint so replicas can be compared. Every label is a registry key, a danger level or the fingerprint
 * hash; a setting's value is never written (rules/19, rule 76). A failure here never fails the scrape.
 */
@Injectable()
export class TunableSettingsMetricsExporter implements OnModuleInit {
  private readonly logger = new Logger(TunableSettingsMetricsExporter.name);

  constructor(
    private readonly sink: TunableSettingsMetricsSink,
    private readonly reader: CachedSettingsReader,
    private readonly metrics: ChatMediaMetricsService,
  ) {}

  onModuleInit(): void {
    this.metrics.registerSection(() => this.render());
  }

  render(): string {
    try {
      return this.build();
    } catch (error: unknown) {
      this.logger.warn(
        `render: unavailable - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return '';
    }
  }

  private build(): string {
    const loaded = this.reader.loadedVersion();
    const lines: string[] = [];
    this.family(
      lines,
      NAMES.invalid,
      'counter',
      'Times the reader found a stored value invalid and refused it, by registry key.',
      [...this.sink.invalidCounts()].map(([key, value]) => ({ labels: { key }, value })),
    );
    this.family(
      lines,
      NAMES.loadFailures,
      'counter',
      'Failed loads of the settings table; the last good values keep being served.',
      [{ value: this.sink.loadFailureCount() }],
    );
    this.family(
      lines,
      NAMES.changes,
      'counter',
      'Admin updates and resets of a setting, by registry key and its danger level (none, caution, dangerous). Per replica: use sum().',
      this.sink.changeCounts().map(({ key, danger, count }) => ({
        labels: { key, danger },
        value: count,
      })),
    );
    this.family(
      lines,
      NAMES.staleSeconds,
      'gauge',
      'Seconds the table has not loaded while loads fail; 0 when healthy.',
      [{ value: loaded.staleSeconds }],
    );
    this.family(
      lines,
      NAMES.invalidKeys,
      'gauge',
      'Settings whose stored value is invalid right now (the default or last good value is served).',
      [{ value: loaded.invalidKeys.length }],
    );
    this.family(
      lines,
      NAMES.loadedRows,
      'gauge',
      'Rows of the settings table in the last successful load.',
      [{ value: loaded.rowCount }],
    );
    this.family(
      lines,
      NAMES.loadedMaxVersion,
      'gauge',
      'Highest row version in the last successful load.',
      [{ value: loaded.maxVersion }],
    );
    if (loaded.loadedAt !== null) {
      this.family(lines, NAMES.loadedTimestamp, 'gauge', 'Unix time of the last successful load.', [
        { value: loaded.loadedAt / MS_PER_SECOND },
      ]);
      this.family(
        lines,
        NAMES.loadedInfo,
        'gauge',
        'Always 1; the fingerprint label is a hash of the loaded key:version pairs and is the same on every replica serving the same table.',
        [{ labels: { fingerprint: loaded.fingerprint }, value: 1 }],
      );
    }
    return `${lines.join('\n')}\n`;
  }

  private family(
    lines: string[],
    name: string,
    type: 'counter' | 'gauge',
    help: string,
    samples: readonly Sample[],
  ): void {
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
    for (const { labels, value } of samples) {
      const rendered =
        labels === undefined
          ? ''
          : `{${Object.entries(labels)
              .map(([label, text]) => `${label}="${escapeMetricLabelValue(text)}"`)
              .join(',')}}`;
      lines.push(`${name}${rendered} ${String(value)}`);
    }
  }
}
