import { Injectable, Logger } from '@nestjs/common';
import { type MetricCounter, type MetricHistogram, MetricsRegistry } from '@claw/shared-utilities';

import type { ImageGenerationMetricOutcome } from '../../../common/enums';
import {
  IMAGE_GENERATION_DURATION_METRIC,
  IMAGE_GENERATION_METRIC,
  MS_PER_SECOND,
} from '../constants/image-media-metrics.constants';

/**
 * image-service's media metrics, scraped at `GET /api/v1/metrics` (internal
 * only). Recording never throws; an unknown provider is counted as `other`.
 * Other modules add a section of their own (the settings registry's `claw_image_settings_*`)
 * with `registerSection`; a section that throws is skipped so one module's figures never fail the scrape.
 */
@Injectable()
export class ImageMediaMetricsService {
  private readonly logger = new Logger(ImageMediaMetricsService.name);
  private readonly sections: Array<() => string> = [];
  private readonly registry = new MetricsRegistry();
  private readonly generations: MetricCounter = this.registry.counter(IMAGE_GENERATION_METRIC);
  private readonly duration: MetricHistogram = this.registry.histogram(
    IMAGE_GENERATION_DURATION_METRIC,
  );

  recordGeneration(
    provider: string,
    outcome: ImageGenerationMetricOutcome,
    elapsedMs: number,
  ): void {
    this.generations.inc({ provider, outcome });
    this.duration.observe({ provider, outcome }, elapsedMs / MS_PER_SECOND);
  }

  registerSection(render: () => string): void {
    this.sections.push(render);
  }

  render(): string {
    return [
      this.registry.render(),
      ...this.sections.map((section) => this.renderSection(section)),
    ].join('');
  }

  private renderSection(render: () => string): string {
    try {
      return render();
    } catch (error: unknown) {
      this.logger.warn(
        `render: a section is unavailable - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return '';
    }
  }
}
