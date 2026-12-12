import { Injectable, Logger } from '@nestjs/common';
import { type MetricCounter, MetricsRegistry } from '@claw/shared-utilities';

import { CLAIM_DEFERRED_METRIC } from '../constants/thread-generation-metrics.constants';

/**
 * What Prometheus scrapes at `GET /api/v1/metrics` (internal only, no nginx route). One registry per process;
 * other modules add a section (the settings registry does) and this class joins them. A section that throws is
 * skipped, so a scrape never fails over one module's figures. Every figure is a count or a state, never an owner,
 * a job or a model (rules/19).
 */
@Injectable()
export class ThreadGenerationMetricsService {
  private readonly logger = new Logger(ThreadGenerationMetricsService.name);
  private readonly registry = new MetricsRegistry();
  private readonly claimDeferred: MetricCounter = this.registry.counter(CLAIM_DEFERRED_METRIC);

  private readonly sections: Array<() => string> = [];

  constructor() {
    // Declare the series at 0 so a rate() over it exists before the first deferral.
    this.claimDeferred.inc({}, 0);
  }

  registerSection(render: () => string): void {
    this.sections.push(render);
  }

  recordClaimDeferred(): void {
    this.claimDeferred.inc({});
  }

  render(): string {
    return `${this.registry.render()}${this.renderSections()}`;
  }

  private renderSections(): string {
    return this.sections
      .map((render) => {
        try {
          return render();
        } catch (error: unknown) {
          this.logger.warn(
            `render: a section is unavailable - ${error instanceof Error ? error.message : 'unknown error'}`,
          );
          return '';
        }
      })
      .join('');
  }
}
