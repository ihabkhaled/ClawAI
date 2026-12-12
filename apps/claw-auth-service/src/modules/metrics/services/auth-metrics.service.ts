import { Injectable, Logger } from '@nestjs/common';
import { ClientSurface } from '@claw/shared-types';
import { type MetricCounter, MetricsRegistry } from '@claw/shared-utilities';

import { UsersRepository } from '../../users/repositories/users.repository';
import {
  MODEL_REQUESTS_BY_CLIENT_METRIC,
  ONLINE_USERS_METRIC_HEADER,
  ONLINE_USERS_METRIC_NAME,
} from '../constants/auth-metrics.constants';

/**
 * What Prometheus scrapes at `GET /api/v1/metrics` (internal only). The request
 * counter is per replica and summed in PromQL; the online gauge is read from the
 * database at scrape time, so every replica reports the same figure.
 */
@Injectable()
export class AuthMetricsService {
  private readonly logger = new Logger(AuthMetricsService.name);
  private readonly registry = new MetricsRegistry();
  private readonly modelRequests: MetricCounter = this.registry.counter(
    MODEL_REQUESTS_BY_CLIENT_METRIC,
  );

  private readonly sections: Array<() => string> = [];

  constructor(private readonly users: UsersRepository) {}

  /**
   * Another module adds its own series to this scrape (the settings registry does). A section that throws
   * is skipped, so a scrape never fails over one module's figures.
   */
  registerSection(render: () => string): void {
    this.sections.push(render);
  }

  recordModelRequest(client: ClientSurface | undefined): void {
    this.modelRequests.inc({ client: client ?? ClientSurface.UNKNOWN });
  }

  async render(): Promise<string> {
    return `${this.registry.render()}${await this.renderOnlineUsers()}${this.renderSections()}`;
  }

  private renderSections(): string {
    return this.sections
      .map((render) => {
        try {
          return render();
        } catch (error: unknown) {
          this.logger.warn(
            `renderSections: a section is unavailable - ${error instanceof Error ? error.message : 'unknown error'}`,
          );
          return '';
        }
      })
      .join('');
  }

  /** The gauge, or nothing when it cannot be read: a scrape never fails over it. */
  private async renderOnlineUsers(): Promise<string> {
    try {
      const online = await this.users.countOnlineByClient(new Date());
      // Every app is present (zero filled). Lower case, as the registry writes the counter's labels.
      const series = Object.entries(online).map(
        ([client, count]) =>
          `${ONLINE_USERS_METRIC_NAME}{client="${client.toLowerCase()}"} ${String(count)}`,
      );
      return `${[...ONLINE_USERS_METRIC_HEADER, ...series].join('\n')}\n`;
    } catch (error: unknown) {
      this.logger.warn(
        `renderOnlineUsers: unavailable - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return '';
    }
  }
}
