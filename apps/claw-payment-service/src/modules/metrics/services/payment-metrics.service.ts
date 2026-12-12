import { Injectable, Logger } from '@nestjs/common';

/**
 * What Prometheus scrapes at `GET /api/v1/metrics` (internal only, no nginx route). payment-service keeps no
 * counter of its own: each module adds a section (the settings registry does) and this class joins them. A
 * section that throws is skipped, so a scrape never fails over one module's figures. Every figure is a count
 * or a state, never an amount, a user or a provider reference (rules/19).
 */
@Injectable()
export class PaymentMetricsService {
  private readonly logger = new Logger(PaymentMetricsService.name);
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
