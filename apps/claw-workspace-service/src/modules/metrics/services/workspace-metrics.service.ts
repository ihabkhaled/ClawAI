import { Injectable, Logger } from '@nestjs/common';

/**
 * What Prometheus scrapes at `GET /api/v1/metrics` (internal only, no nginx route). Modules add a
 * section (the settings registry does) and this class joins them. A section that throws is skipped,
 * so a scrape never fails over one module's figures. Counts and states only, never a user, a file or an address
 * (rules/19).
 */
@Injectable()
export class WorkspaceMetricsService {
  private readonly logger = new Logger(WorkspaceMetricsService.name);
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
