import { Controller, Get, Header } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { PROMETHEUS_TEXT_CONTENT_TYPE } from '@claw/shared-utilities';

import { Public } from '../../../app/decorators/public.decorator';
import { RoutingMetricsService } from '../services/routing-metrics.service';

/**
 * What Prometheus scrapes (ADR-113). Reachable only inside the Docker network: nginx has no
 * `/api/v1/metrics` location, so the path falls to the frontend. Counts and states only; nothing about a
 * customer, a prompt or a provider key (rules/19).
 */
@Controller('metrics')
@Public()
@SkipThrottle()
export class MetricsController {
  constructor(private readonly metrics: RoutingMetricsService) {}

  @Get()
  @Header('Content-Type', PROMETHEUS_TEXT_CONTENT_TYPE)
  scrape(): string {
    return this.metrics.render();
  }
}
