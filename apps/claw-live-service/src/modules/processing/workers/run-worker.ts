import { Logger } from '@nestjs/common';

import { LiveChunkOutcome } from '../../../common/enums/live-chunk-outcome.enum';
import { LiveRunEndReason } from '../../../common/enums/live-run-end-reason.enum';
import { LiveRunFailureCode } from '../../../common/enums/live-run-failure-code.enum';
import { LiveStatusCode } from '../../../common/enums/live-status-code.enum';
import { LiveRunStatus } from '../../../generated/prisma';
import { LiveScanRefusalReason } from '../../file-scan/enums/live-scan-refusal-reason.enum';
import { LiveScanRefusalError } from '../../file-scan/errors/live-scan-refusal.error';
import {
  RUN_LEASE_MS,
  WORKER_DELAYED_AFTER_MS,
  WORKER_MAX_POLL_FAILURES,
  WORKER_POLL_MS,
  WORKER_SCAN_UNAVAILABLE_CEILING_MS,
} from '../constants/processing.constants';
import { LeaseLostError, LiveRunFatalError } from '../errors/processing.errors';
import type { RunWorkerDeps } from '../types/run-worker.types';
import type {
  AudioChunk,
  ChunkPoll,
  RunChunkSource,
  RunMemory,
  WorkerContext,
} from '../types/processing.types';
import { liveRunFailureCodeOf } from '../utilities/run-failure.utility';
import { createRunMemory } from '../utilities/run-memory.utility';

/**
 * One claimed run's loop (section 4): renew the lease (fenced) → poll the source →
 * transcribe each chunk → DELAYED/ACTIVE → background summary, translation, vision and
 * snapshot (single-flight) → repeat. STOPPING → STOPPED; source end → FINAL card +
 * ENDED. A LeaseLostError at any point means another worker owns the run: exit silently.
 * A restarted worker starts at the Live Edge with fresh memory; nothing is back-filled.
 * The source is either the HLS/fixture puller or, for BROWSER_CAPTURE runs, the queue of
 * the viewer's tab-audio chunks (no fetch, no ffmpeg input); everything after is the same.
 */
export class RunWorker {
  private readonly logger = new Logger(RunWorker.name);
  private readonly memory: RunMemory = createRunMemory(Date.now());
  private stopped = false;
  private status: LiveRunStatus = LiveRunStatus.PENDING;
  private lastProgressWallAt = Date.now();
  private pollFailures = 0;
  /** When the safety scan first gave no verdict in the current unbroken stretch; null while it answers. */
  private scanUnavailableSince: number | null = null;
  private background: Promise<void> | null = null;
  private contextJob: Promise<void> | null = null;

  constructor(
    private readonly deps: RunWorkerDeps,
    private readonly context: WorkerContext,
    private readonly source: RunChunkSource,
  ) {}

  get runId(): string {
    return this.context.lease.runId;
  }

  /** Asks the loop to exit at its next boundary (shutdown). */
  stop(): void {
    this.stopped = true;
  }

  async run(): Promise<void> {
    try {
      await this.deps.lifecycle.activate(this.context);
      while (!this.stopped) {
        if (await this.iterate()) return;
        await new Promise((done) => setTimeout(done, WORKER_POLL_MS));
      }
    } catch (error: unknown) {
      await this.onError(error);
    } finally {
      await this.background?.catch(() => {});
      await this.contextJob?.catch(() => {});
      this.deps.translations.dropRun(this.runId);
      await this.source.dispose();
    }
  }

  /** One loop pass; true when the run is over. */
  async iterate(): Promise<boolean> {
    this.status = await this.deps.writer.renew(this.context.lease);
    if (this.status === LiveRunStatus.STOPPING) {
      await this.finish(LiveRunStatus.STOPPED, LiveRunEndReason.NO_VIEWERS);
      return true;
    }
    const poll = await this.pollSource();
    for (const chunk of poll.chunks) await this.processChunk(chunk);
    if (poll.mediaSeconds !== undefined && poll.chunks.length > 0) {
      await this.deps.writer.recordMediaProgress(this.context.lease, poll.mediaSeconds);
    }
    await this.updateDelay();
    if (poll.ended) {
      await this.holdingLease(() => this.completeAnalysis(poll.latestSegmentFile));
      await this.finish(LiveRunStatus.ENDED, LiveRunEndReason.SOURCE_ENDED);
      return true;
    }
    this.kickBackground(poll.latestSegmentFile);
    this.kickContextRefresh();
    return false;
  }

  /** Everything still owed once the source ends: summaries, the report, then the context. */
  private async completeAnalysis(segmentFile: string | null): Promise<void> {
    await this.background?.catch(() => {});
    await this.contextJob?.catch(() => {});
    await this.deps.translations.flushCaptions(this.context, true);
    await this.summarizeTheRest(segmentFile);
    await this.deps.summaries.summarizeFinal(this.context, this.memory);
    await this.writeReport();
    await this.writeContext();
  }

  /**
   * The loop renews the lease once per pass, but the end of a run is one long pass (report, web
   * research). Without this another worker claimed the run after 15 s and the work was lost.
   * A renewal that fails is ignored here: the next write of the work fails the same way.
   */
  private async holdingLease(work: () => Promise<void>): Promise<void> {
    const beat = setInterval(() => {
      void this.deps.writer.renew(this.context.lease).catch(() => {});
    }, RUN_LEASE_MS / 3);
    try {
      await work();
    } finally {
      clearInterval(beat);
    }
  }

  private async pollSource(): Promise<ChunkPoll> {
    try {
      const poll = await this.source.poll();
      this.pollFailures = 0;
      this.scanUnavailableSince = null;
      return poll;
    } catch (error: unknown) {
      if (error instanceof LeaseLostError) throw error;
      // A failure that cannot change by polling again, or an infected input: the run ends now, not after 30 polls.
      if (this.endsTheRun(error)) throw error;
      if (
        error instanceof LiveScanRefusalError &&
        error.reason === LiveScanRefusalReason.UNAVAILABLE
      ) {
        return this.scanUnavailable();
      }
      this.pollFailures += 1;
      // The reason only (a fetcher message names the host, never a signed query string).
      const reason = error instanceof Error ? error.message.slice(0, 160) : 'unknown';
      this.logger.warn(`run ${this.runId} poll failed (${String(this.pollFailures)}): ${reason}`);
      if (this.pollFailures >= WORKER_MAX_POLL_FAILURES) {
        // The last failure's own reason when it has one (an unreadable file), else the source is unreachable.
        throw new Error(liveRunFailureCodeOf(error) ?? LiveRunFailureCode.SOURCE_UNREACHABLE);
      }
      return { chunks: [], ended: false, latestSegmentFile: null };
    }
  }

  private endsTheRun(error: unknown): boolean {
    return (
      error instanceof LiveRunFatalError ||
      (error instanceof LiveScanRefusalError && error.reason === LiveScanRefusalReason.REJECTED)
    );
  }

  /**
   * The safety scan gave no verdict: the input was refused, so nothing is read, but the run waits (file-service
   * restarts and deploys) instead of counting a failed poll. A separate ceiling ends a scanner that does not come back.
   */
  private scanUnavailable(): ChunkPoll {
    this.scanUnavailableSince ??= Date.now();
    if (Date.now() - this.scanUnavailableSince >= WORKER_SCAN_UNAVAILABLE_CEILING_MS) {
      throw new Error(LiveRunFailureCode.SCAN_UNAVAILABLE);
    }
    this.logger.warn(`run ${this.runId} waits: the safety scan gave no verdict`);
    return { chunks: [], ended: false, latestSegmentFile: null };
  }

  private async processChunk(chunk: AudioChunk): Promise<void> {
    const result = await this.deps.transcripts.handleChunk(this.context, this.memory, chunk);
    if (result.outcome !== LiveChunkOutcome.GAP) {
      this.lastProgressWallAt = Date.now();
      await this.deps.writer.recordWork(this.context.lease);
    }
    if (result.line) this.deps.translations.enqueueCaption(this.runId, result.line);
  }

  private async updateDelay(): Promise<void> {
    const stale = Date.now() - this.lastProgressWallAt > WORKER_DELAYED_AFTER_MS;
    if (stale && this.status === LiveRunStatus.ACTIVE) {
      await this.deps.lifecycle.setStatus(
        this.context,
        LiveRunStatus.DELAYED,
        LiveStatusCode.DELAYED,
      );
      this.status = LiveRunStatus.DELAYED;
    } else if (!stale && this.status === LiveRunStatus.DELAYED) {
      await this.deps.lifecycle.setStatus(
        this.context,
        LiveRunStatus.ACTIVE,
        LiveStatusCode.ANALYZING,
      );
      this.status = LiveRunStatus.ACTIVE;
    }
  }

  private kickBackground(segmentFile: string | null): void {
    if (this.background) return;
    this.background = this.runBackground(segmentFile)
      .catch((error: unknown) => {
        if (error instanceof LeaseLostError) this.stopped = true;
        else this.logger.warn(`run ${this.runId}: background step failed`);
      })
      .finally(() => {
        this.background = null;
      });
  }

  /** Research takes a minute, so a live stream's context refresh never holds the summaries back. */
  private kickContextRefresh(): void {
    if (this.contextJob) return;
    this.contextJob = this.deps.contexts
      .refresh(this.context, this.memory)
      .catch((error: unknown) => {
        if (error instanceof LeaseLostError) this.stopped = true;
        else this.logger.warn(`run ${this.runId}: context refresh failed`);
      })
      .finally(() => {
        this.contextJob = null;
      });
  }

  private async runBackground(segmentFile: string | null): Promise<void> {
    await this.deps.translations.flushCaptions(this.context);
    // summarize translates each changed card before publishing it.
    if (this.deps.summaries.shouldSummarize(this.memory))
      await this.deps.summaries.summarize(this.context, this.memory);
    await this.deps.vision.maybeSample(this.context, this.memory, segmentFile);
    await this.deps.summaries.maybeSnapshot(this.context, this.memory);
  }

  /**
   * At the end, what was never summarized gets its summary card (and the last frame its visual
   * note) before the final summary, which is built from those cards. A short video (one 30 s
   * summary piece, a 20 s reel) used to end with no card and so no report at all (2026-11-25).
   */
  private async summarizeTheRest(segmentFile: string | null): Promise<void> {
    if (this.memory.pendingFirst !== null) {
      await this.deps.summaries.summarize(this.context, this.memory);
    }
    await this.deps.vision.maybeSample(this.context, this.memory, segmentFile);
  }

  /** The detailed video report (summary runs only); a failure never keeps the run from ending. */
  private async writeReport(): Promise<void> {
    try {
      await this.deps.reports.writeReport(this.context, this.memory);
    } catch (error: unknown) {
      if (error instanceof LeaseLostError) throw error;
      this.logger.warn(`run ${this.runId}: video report failed`);
    }
  }

  /** The context card over the whole run; a failure never keeps the run from ending. */
  private async writeContext(): Promise<void> {
    try {
      await this.deps.contexts.write(this.context, this.memory);
    } catch (error: unknown) {
      if (error instanceof LeaseLostError) throw error;
      this.logger.warn(`run ${this.runId}: context card failed`);
    }
  }

  private async finish(status: LiveRunStatus, reason: LiveRunEndReason): Promise<void> {
    await this.deps.lifecycle.finish(this.context, status, reason, this.memory.processedMs);
  }

  private async onError(error: unknown): Promise<void> {
    if (error instanceof LeaseLostError) {
      this.logger.log(`run ${this.runId}: lease lost, worker exits`);
      return;
    }
    const code = error instanceof Error ? error.message.slice(0, 60) : 'UNKNOWN';
    this.logger.warn(`run ${this.runId}: worker failed (${code})`);
    try {
      await this.deps.lifecycle.finish(
        this.context,
        LiveRunStatus.FAILED,
        LiveRunEndReason.FAILED,
        this.memory.processedMs,
        liveRunFailureCodeOf(error) ?? LiveRunFailureCode.FAILED,
      );
    } catch {
      // The run may be gone or taken over: there is nothing left to tell.
    }
  }
}
