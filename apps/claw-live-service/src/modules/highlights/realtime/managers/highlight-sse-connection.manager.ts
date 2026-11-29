import { HighlightEventType, type HighlightStreamEvent } from '@claw/shared-types';
import type { Logger } from '@nestjs/common';
import type { Response } from 'express';

import { HighlightJobStatus } from '../../../../generated/prisma';
import type { JobViewPort } from '../../contracts/ports/highlight-job-view.port';
import { HIGHLIGHT_SSE_HEADERS } from '../constants/highlight-sse.constants';
import type { HighlightStreamJobRepository } from '../repositories/highlight-stream-job.repository';
import type { HighlightEventBusService } from '../services/highlight-event-bus.service';
import type {
  HighlightSseTimings,
  HighlightStreamUnsubscribe,
  HighlightStreamViewer,
} from '../types/highlight-realtime.types';
import { formatStreamFrame } from '../utilities/highlight-stream-frame.utility';

/**
 * One open job stream. Not injectable: built per connection by HighlightSseManager.
 *
 * The first frame is a snapshot read from the database. Order, so no frame is lost: subscribe and
 * buffer, read the newest sequence, then the database. Every frame up to that sequence was
 * published after its commit, so the snapshot already holds it; the snapshot carries that
 * sequence, and only newer frames follow (the replay list first, then the buffer). A reconnect
 * therefore needs nothing from Last-Event-ID: its snapshot replaces the client's state.
 *
 * The stream stays open after the job ends, because publications report here for days.
 */
export class HighlightSseConnection {
  private unsubscribe: HighlightStreamUnsubscribe | undefined;
  private heartbeatTimer: NodeJS.Timeout | undefined;
  private recheckTimer: NodeJS.Timeout | undefined;
  private closed = false;
  private started = false;
  private buffered: HighlightStreamEvent[] | null = [];
  private lastSeq = 0;
  private rechecking = false;

  constructor(
    private readonly bus: HighlightEventBusService,
    private readonly jobs: HighlightStreamJobRepository,
    private readonly views: JobViewPort,
    private readonly response: Response,
    private readonly viewer: HighlightStreamViewer,
    private readonly timings: HighlightSseTimings,
    private readonly logger: Logger,
    private readonly onClose: () => void,
  ) {}

  get isClosed(): boolean {
    return this.closed;
  }

  /** True once the response headers were written. */
  get isStarted(): boolean {
    return this.started;
  }

  /** False, with nothing written, when the job is not the viewer's. */
  async start(): Promise<boolean> {
    const unsubscribe = await this.bus.subscribe(this.viewer.jobId, (event) => {
      this.onLive(event);
    });
    if (this.closed) {
      unsubscribe();
      return true;
    }
    this.unsubscribe = unsubscribe;
    if (!(await this.sendSnapshot())) return false;
    for (const frame of await this.bus.replay(this.viewer.jobId, this.lastSeq)) {
      this.deliver(frame);
    }
    const pending = this.buffered ?? [];
    this.buffered = null;
    for (const frame of pending) this.deliver(frame);
    if (this.closed) return true;
    this.heartbeatTimer = setInterval(() => {
      this.write(': heartbeat\n\n');
    }, this.timings.heartbeatMs);
    this.heartbeatTimer.unref();
    this.recheckTimer = setInterval(() => void this.recheck(), this.timings.recheckMs);
    this.recheckTimer.unref();
    return true;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.heartbeatTimer);
    clearInterval(this.recheckTimer);
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.onClose();
    // Nothing was written yet: the caller still answers with an HTTP error.
    if (this.started) this.response.end();
  }

  /**
   * Closes the stream of a job that is gone, being deleted or no longer the viewer's. When the
   * stream's sequence went backwards (the buffer expired or Redis lost it) a new snapshot resets
   * it, otherwise newer frames would be dropped as old.
   */
  async recheck(): Promise<void> {
    if (this.closed || this.rechecking) return;
    this.rechecking = true;
    try {
      const status = await this.jobs.findOwnedStatus(this.viewer);
      if (status === null || status === HighlightJobStatus.DELETING) {
        this.close();
        return;
      }
      const sequence = await this.bus.currentSequence(this.viewer.jobId);
      if (sequence < this.lastSeq && !(await this.sendSnapshot())) this.close();
    } catch (error: unknown) {
      const name = error instanceof Error ? error.name : typeof error;
      this.logger.warn(`stream recheck failed jobId=${this.viewer.jobId} error=${name}`);
    } finally {
      this.rechecking = false;
    }
  }

  private async sendSnapshot(): Promise<boolean> {
    const { jobId, userId } = this.viewer;
    const seq = await this.bus.currentSequence(jobId);
    const job = await this.views.snapshot(userId, jobId);
    if (job === null) return false;
    if (this.closed) return true;
    if (!this.started) {
      this.started = true;
      this.response.writeHead(200, HIGHLIGHT_SSE_HEADERS);
    }
    this.lastSeq = seq;
    this.write(
      formatStreamFrame({
        id: `${jobId}:${String(seq)}`,
        seq,
        jobId,
        type: HighlightEventType.JOB_SNAPSHOT,
        at: new Date().toISOString(),
        data: { job },
      }),
    );
    return true;
  }

  private onLive(event: HighlightStreamEvent): void {
    if (this.buffered !== null) {
      this.buffered.push(event);
      return;
    }
    this.deliver(event);
  }

  private deliver(event: HighlightStreamEvent): void {
    if (this.closed || event.seq <= this.lastSeq) return;
    this.lastSeq = event.seq;
    this.write(formatStreamFrame(event));
  }

  private write(chunk: string): void {
    if (this.closed) return;
    this.response.write(chunk);
  }
}
