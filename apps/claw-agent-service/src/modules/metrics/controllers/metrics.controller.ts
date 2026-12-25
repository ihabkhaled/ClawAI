import { Controller, Get, Header } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '@claw/shared-auth';
import { PROMETHEUS_TEXT_CONTENT_TYPE } from '@claw/shared-utilities';

import { AgentMetricsService } from '../services/agent-metrics.service';

/**
 * What Prometheus scrapes (ADR-113). Reachable only inside the Docker network: nginx has no
 * `/api/v1/metrics` location, so the path never leaves the host.
 */
@Controller('metrics')
@Public()
@SkipThrottle()
export class MetricsController {
  constructor(private readonly metrics: AgentMetricsService) {}

  @Get()
  @Header('Content-Type', PROMETHEUS_TEXT_CONTENT_TYPE)
  scrape(): string {
    return this.metrics.render();
  }
}
