import { Injectable, Logger } from '@nestjs/common';
import { type MetricCounter, type MetricHistogram, MetricsRegistry } from '@claw/shared-utilities';

import type {
  FileDeliveryMode,
  SpeechAttemptOutcome,
  SpeechJobStatus,
  SpeechProvider,
  VisionHelperOutcome,
} from '../../../common/enums';
import {
  ATTACHMENT_DELIVERY_METRIC,
  MS_PER_SECOND,
  TTS_FIRST_SEGMENT_METRIC,
  TTS_JOB_DURATION_METRIC,
  TTS_JOB_METRIC,
  TTS_SEGMENT_METRIC,
  VISION_HELPER_METRIC,
} from '../constants/chat-media-metrics.constants';

/**
 * chat-service's media metrics, scraped at `GET /api/v1/metrics` (internal
 * only). One registry per replica; PromQL sums the four. Recording never
 * throws and takes enum values only, so no id can become a label.
 *
 * Other modules add a section of their own (the settings registry's
 * `claw_chat_settings_*`) with `registerSection`; `render` joins the media
 * registry and every section, and a section that throws is skipped so one
 * module's figures never fail the scrape.
 */
@Injectable()
export class ChatMediaMetricsService {
  private readonly logger = new Logger(ChatMediaMetricsService.name);
  private readonly sections: Array<() => string> = [];
  private readonly registry = new MetricsRegistry();
  private readonly delivery: MetricCounter = this.registry.counter(ATTACHMENT_DELIVERY_METRIC);
  private readonly visionHelper: MetricCounter = this.registry.counter(VISION_HELPER_METRIC);
  private readonly ttsSegments: MetricCounter = this.registry.counter(TTS_SEGMENT_METRIC);
  private readonly ttsFirstSegment: MetricHistogram =
    this.registry.histogram(TTS_FIRST_SEGMENT_METRIC);
  private readonly ttsJobs: MetricCounter = this.registry.counter(TTS_JOB_METRIC);
  private readonly ttsJobDuration: MetricHistogram =
    this.registry.histogram(TTS_JOB_DURATION_METRIC);

  recordAttachmentDelivery(mode: FileDeliveryMode): void {
    this.delivery.inc({ mode });
  }

  recordVisionHelper(outcome: VisionHelperOutcome): void {
    this.visionHelper.inc({ outcome });
  }

  recordTtsSegmentAttempt(provider: SpeechProvider, outcome: SpeechAttemptOutcome): void {
    this.ttsSegments.inc({ provider, outcome });
  }

  recordTtsFirstSegment(provider: SpeechProvider, elapsedMs: number): void {
    this.ttsFirstSegment.observe({ provider }, elapsedMs / MS_PER_SECOND);
  }

  recordTtsJob(status: SpeechJobStatus, elapsedMs: number): void {
    this.ttsJobs.inc({ status });
    this.ttsJobDuration.observe({ status }, elapsedMs / MS_PER_SECOND);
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
