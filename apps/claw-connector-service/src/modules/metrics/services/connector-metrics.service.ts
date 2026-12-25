import { Injectable, Logger } from '@nestjs/common';

/**
 * What Prometheus scrapes at `GET /api/v1/metrics` (internal only, no nginx route). Each module
 * adds a section; a section that throws is skipped. Counts and states only (rules/19).
 */
@Injectable()
export class ConnectorMetricsService {
  private readonly logger = new Logger(ConnectorMetricsService.name);
  private readonly sections: Array<() => string> = [];

  registerSection(render: () => string): void {
    this.sections.push(render);
  }

  render(): string {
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
