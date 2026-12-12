import { Injectable, Logger } from '@nestjs/common';
import { type MetricCounter, type MetricHistogram, MetricsRegistry } from '@claw/shared-utilities';

import type {
  ChunkedUploadRefusal,
  ClamScanOutcome,
  MediaJobKind,
  TranscriptionAttemptStatus,
  TranscriptionMetricOutcome,
  TranscriptionMetricSource,
  VideoProcessingOutcome,
} from '../../../common/enums';
import {
  ANTIVIRUS_SCAN_METRIC,
  CHUNKED_UPLOAD_REFUSAL_METRIC,
  MEDIA_QUEUE_WAIT_METRIC,
  MS_PER_SECOND,
  TRANSCRIPTION_ATTEMPT_METRIC,
  TRANSCRIPTION_JOB_DURATION_METRIC,
  VIDEO_PROCESSING_DURATION_METRIC,
  VIDEO_PROCESSING_METRIC,
} from '../constants/file-media-metrics.constants';

/**
 * file-service's metrics, scraped at `GET /api/v1/metrics` (internal only).
 * Recording never throws and takes enum values only. A module that keeps its
 * own series (the settings registry does) adds a section; a section that
 * throws is skipped, so a scrape never fails over one module's figures.
 */
@Injectable()
export class FileMediaMetricsService {
  private readonly logger = new Logger(FileMediaMetricsService.name);
  private readonly registry = new MetricsRegistry();
  private readonly sections: Array<() => string> = [];
  private readonly transcriptionAttempts: MetricCounter = this.registry.counter(
    TRANSCRIPTION_ATTEMPT_METRIC,
  );
  private readonly transcriptionJobs: MetricHistogram = this.registry.histogram(
    TRANSCRIPTION_JOB_DURATION_METRIC,
  );
  private readonly videoJobs: MetricCounter = this.registry.counter(VIDEO_PROCESSING_METRIC);
  private readonly videoDuration: MetricHistogram = this.registry.histogram(
    VIDEO_PROCESSING_DURATION_METRIC,
  );
  private readonly antivirusScans: MetricCounter = this.registry.counter(ANTIVIRUS_SCAN_METRIC);
  private readonly queueWait: MetricHistogram = this.registry.histogram(MEDIA_QUEUE_WAIT_METRIC);
  private readonly chunkedUploadRefusals: MetricCounter = this.registry.counter(
    CHUNKED_UPLOAD_REFUSAL_METRIC,
  );

  recordTranscriptionAttempt(provider: string, outcome: TranscriptionMetricOutcome): void {
    this.transcriptionAttempts.inc({ provider, outcome });
  }

  recordTranscriptionJob(
    source: TranscriptionMetricSource,
    status: TranscriptionAttemptStatus,
    elapsedMs: number,
  ): void {
    this.transcriptionJobs.observe({ source, status }, elapsedMs / MS_PER_SECOND);
  }

  recordChunkedUploadRefusal(reason: ChunkedUploadRefusal): void {
    this.chunkedUploadRefusals.inc({ reason });
  }

  recordAntivirusScan(outcome: ClamScanOutcome): void {
    this.antivirusScans.inc({ outcome });
  }

  recordVideoJob(outcome: VideoProcessingOutcome, elapsedMs: number): void {
    this.videoJobs.inc({ outcome });
    this.videoDuration.observe({ outcome }, elapsedMs / MS_PER_SECOND);
  }

  /**
   * Publish → start, from the event's own ISO `timestamp`. A missing or
   * unparsable stamp, or a clock skew into the future, records nothing.
   */
  recordQueueWait(job: MediaJobKind, publishedAt: string | undefined, now: number): void {
    const published = publishedAt === undefined ? Number.NaN : Date.parse(publishedAt);
    if (Number.isFinite(published) && now >= published) {
      this.queueWait.observe({ job }, (now - published) / MS_PER_SECOND);
    }
  }

  registerSection(render: () => string): void {
    this.sections.push(render);
  }

  render(): string {
    const sections = this.sections.map((section) => {
      try {
        return section();
      } catch (error: unknown) {
        this.logger.warn(
          `render: a section is unavailable - ${error instanceof Error ? error.message : 'unknown error'}`,
        );
        return '';
      }
    });
    return [this.registry.render(), ...sections].join('');
  }
}
