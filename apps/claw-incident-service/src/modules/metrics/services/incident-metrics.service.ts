import { Injectable, Logger } from '@nestjs/common';

import type { IncidentMetric } from '../../incidents/enums/incident-metric.enum';
import type { IncidentMetricsPort } from '../../incidents/types/incident-ports.types';
import { INCIDENT_METRICS_PREFIX } from '../../tunable-settings/constants/tunable-settings.constants';
import { renderMetricLabels } from '../utilities/metric-labels.utility';

/** This service's counters, plus the sections other modules add (the settings registry does). */
@Injectable()
export class IncidentMetricsService implements IncidentMetricsPort {
  private readonly logger = new Logger(IncidentMetricsService.name);
  private readonly sections: Array<() => string> = [];
  private readonly counters = new Map<IncidentMetric, Map<string, number>>();

  registerSection(render: () => string): void {
    this.sections.push(render);
  }

  increment(
    metric: IncidentMetric,
    amount = 1,
    labels: Readonly<Record<string, string>> = {},
  ): void {
    const series = this.counters.get(metric) ?? new Map<string, number>();
    const key = renderMetricLabels(labels);
    series.set(key, (series.get(key) ?? 0) + amount);
    this.counters.set(metric, series);
  }

  render(): string {
    const sections = this.sections.map((render) => this.renderSection(render));
    return [this.renderCounters(), ...sections].join('');
  }

  private renderCounters(): string {
    return [...this.counters]
      .map(([metric, series]) => {
        const name = `${INCIDENT_METRICS_PREFIX}_${metric}_total`;
        const lines = [...series].map(([labels, value]) => `${name}${labels} ${String(value)}\n`);
        return `# TYPE ${name} counter\n${lines.join('')}`;
      })
      .join('');
  }

  /** A section that throws is skipped, so a scrape never fails over one module's figures. */
  private renderSection(render: () => string): string {
    try {
      return render();
    } catch (error: unknown) {
      this.logger.warn(
        `render: a section is unavailable - ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      return '';
    }
  }
}
