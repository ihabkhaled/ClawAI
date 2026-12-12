import { Injectable, Logger } from '@nestjs/common';

/**
 * What Prometheus scrapes at `GET /api/v1/metrics` (internal only, no nginx route). threads-service keeps no
 * counter of its own: each module adds a section (the settings registry does) and this class joins them. A
 * section that throws is skipped, so a scrape never fails over one module's figures. Every figure is a count
 * or a state, never a user, a Thread or a comment (rules/19).
 */
@Injectable()
export class ThreadsMetricsService {
  private readonly logger = new Logger(ThreadsMetricsService.name);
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
