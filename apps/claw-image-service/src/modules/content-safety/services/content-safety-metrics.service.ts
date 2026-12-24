import { Injectable, Optional } from '@nestjs/common';
import { type MetricCounter, MetricsRegistry } from '@claw/shared-utilities';

import { ImageMediaMetricsService } from '../../metrics/services/image-media-metrics.service';
import {
  CONTENT_SAFETY_CHECKS_METRIC,
  CONTENT_SAFETY_COST_METRIC,
} from '../constants/content-safety.constants';
import type {
  ContentSafetyMetricOutcome,
  ContentSafetySurface,
} from '../enums/content-safety.enums';

/** `claw_image_content_safety_*`: checks by door and outcome, and what the judge cost the platform. */
@Injectable()
export class ContentSafetyMetricsService {
  private readonly registry = new MetricsRegistry();
  private readonly checks: MetricCounter = this.registry.counter(CONTENT_SAFETY_CHECKS_METRIC);
  private readonly cost: MetricCounter = this.registry.counter(CONTENT_SAFETY_COST_METRIC);

  constructor(@Optional() metrics?: ImageMediaMetricsService) {
    metrics?.registerSection(() => this.registry.render());
  }

  record(surface: ContentSafetySurface, outcome: ContentSafetyMetricOutcome): void {
    this.checks.inc({ surface, outcome });
  }

  recordCost(costMicroUsd: number | null): void {
    if (costMicroUsd !== null && costMicroUsd > 0) this.cost.inc({}, costMicroUsd);
  }
}
