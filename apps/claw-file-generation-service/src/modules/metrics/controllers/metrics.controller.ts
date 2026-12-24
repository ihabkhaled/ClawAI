import { Controller, Get, Header } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { PROMETHEUS_TEXT_CONTENT_TYPE } from '@claw/shared-utilities';

import { Public } from '../../../app/decorators/public.decorator';
import { FileGenerationMetricsService } from '../services/file-generation-metrics.service';

/**
 * What Prometheus scrapes (ADR-113). Reachable only inside the Docker network: nginx has no
 * `/api/v1/metrics` location for this service. Counts and states only, nothing about a user.
 */
@Controller('metrics')
@Public()
@SkipThrottle()
export class MetricsController {
  constructor(private readonly metrics: FileGenerationMetricsService) {}

  @Get()
  @Header('Content-Type', PROMETHEUS_TEXT_CONTENT_TYPE)
  scrape(): string {
    return this.metrics.render();
  }
}
