import { Logger } from '@nestjs/common';

import { FileGenerationKind, FileGenerationStatus } from '../../../generated/prisma';
import { documentTranslationSettings } from '../../document-translation';
import { visualsSettings } from '../../visuals';
import { FILE_ASSET_SWEEP_BATCH } from '../constants/file-asset.constants';
import { FILE_GENERATION_SETTINGS } from '../constants/file-generation.settings';
import {
  FINISHED_STATUSES,
  RENDER_KINDS,
  RUNNING_STATUSES,
  TRANSLATION_KINDS,
} from '../constants/file-generation-queue.constants';
import { GENERATION_FAILURES } from '../constants/generation-failure.constants';
import { type FileGenerationRepository } from '../repositories/file-generation.repository';
import { generationEndCode } from '../utilities/generation-end-code.utility';
import { type FileGenerationAllowance } from './file-generation-allowance';
import { type FileGenerationEventsService } from './file-generation-events.service';
import { type FileGenerationJobRunner } from './file-generation-job.runner';
import { type FileGenerationSettings } from './file-generation-settings';
import { type JobTokenHolds } from './job-token-holds';

/**
 * The durable queue: waiting jobs are QUEUED rows, so a restart loses nothing. Each instance runs at
 * most `maxConcurrentJobs` files and, beside them, `doctranslate.maxConcurrentJobs` translations; a
 * claim is atomic, so replicas share the table. A sweep restarts or fails
 * jobs whose worker died, fails jobs that waited too long and settles leftover reservations, of files and
 * of tokens. A planned stop hands its running jobs back at once and settles the tokens they hold.
 */
export class FileGenerationQueue {
  private readonly logger = new Logger(FileGenerationQueue.name);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly running = new Map<FileGenerationKind, number>();
  private readonly attempts = new Map<string, { startedAt: Date; stop: AbortController }>();
  private pumping: Promise<void> | null = null;
  private again = false;
  private stopped = false;

  constructor(
    private readonly repository: FileGenerationRepository,
    private readonly runner: FileGenerationJobRunner,
    private readonly allowance: FileGenerationAllowance,
    private readonly eventsService: FileGenerationEventsService,
    private readonly settings: FileGenerationSettings,
    private readonly tokens: Pick<JobTokenHolds, 'idle' | 'settleLeft'>,
  ) {}

  start(): void {
    this.stopped = false;
    this.schedule();
  }

  /**
   * Takes no more jobs and hands the running ones back, so a deploy delays them by seconds. The process exits when
   * this returns, so it waits until a stopped translation has settled its tokens.
   */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.pumping;
    await Promise.all(
      [...this.attempts].map(async ([id, { startedAt, stop }]) => {
        // Handed back first: the aborted attempt must not record a failure on the job.
        if (await this.handBack(id, startedAt)) {
          stop.abort();
          await this.tokens.idle(id);
        }
      }),
    );
  }

  /** Starts waiting jobs while there is room. A call made meanwhile runs one more pass. */
  async pump(): Promise<void> {
    if (this.pumping !== null) {
      this.again = true;
      return this.pumping;
    }
    this.pumping = this.drain();
    return this.pumping;
  }

  async sweep(now = new Date()): Promise<void> {
    await this.sweepStuck(now, RENDER_KINDS, this.settings.jobLimitMs(FileGenerationKind.DOCUMENT));
    await this.sweepStuck(
      now,
      TRANSLATION_KINDS,
      this.settings.jobLimitMs(FileGenerationKind.TRANSLATION),
    );
    await this.sweepWaiting(now);
    for (const id of await this.repository.findUnsettledGenerationIds(FILE_ASSET_SWEEP_BATCH)) {
      const holds = await this.allowance.open(id);
      const generation = await this.repository.findById(id);
      // A retry may have queued it since; its holds are then the business of the next run.
      if (generation !== null && FINISHED_STATUSES.includes(generation.status)) {
        const done = generation.status === FileGenerationStatus.COMPLETED;
        await this.allowance.settle(
          id,
          done ? 'CONSUME' : 'RELEASE',
          holds,
          undefined,
          done ? undefined : generationEndCode(generation),
        );
      }
    }
    await this.sweepTokens();
  }

  private async sweepTokens(): Promise<void> {
    const ids = await this.repository.findUnsettledGenerationIds(
      FILE_ASSET_SWEEP_BATCH,
      'tokensOpen',
    );
    for (const id of ids) {
      const generation = await this.repository.findById(id);
      if (generation !== null) {
        await this.tokens.settleLeft(id, generation.userId);
      }
    }
  }

  private schedule(): void {
    const delayMs = this.settings.get(FILE_GENERATION_SETTINGS.queuePollSeconds) * 1000;
    this.timer = setTimeout(() => {
      void this.tick();
    }, delayMs);
  }

  private async tick(): Promise<void> {
    try {
      await this.sweep();
    } catch (error: unknown) {
      this.logger.warn(`sweep: ${String(error)}`);
    }
    await this.pump();
    if (!this.stopped) {
      this.schedule();
    }
  }

  private async drain(): Promise<void> {
    try {
      do {
        this.again = false;
        await this.fill();
      } while (this.again);
    } catch (error: unknown) {
      this.logger.warn(`pump: ${String(error)}`);
    } finally {
      this.pumping = null;
    }
  }

  private async fill(): Promise<void> {
    // Ends when there is no room or nothing waits: a job found is claimed here or by another instance.
    while (!this.stopped) {
      const kinds = this.kindsWithRoom();
      const next = kinds.length === 0 ? null : await this.repository.findNextQueued(kinds);
      if (next === null) {
        return;
      }
      const attempt = new Date();
      if (await this.repository.claim(next.id, attempt)) {
        this.launch(next.id, next.kind, attempt);
      }
    }
  }

  private kindsWithRoom(): FileGenerationKind[] {
    const { maxConcurrentJobs } = FILE_GENERATION_SETTINGS;
    const { VISUAL } = FileGenerationKind;
    const files = this.hasRoom(RENDER_KINDS, this.settings.get(maxConcurrentJobs));
    const visuals =
      files &&
      this.hasRoom([VISUAL], this.settings.get(visualsSettings.settings.maxConcurrentRenders));
    const translations = this.hasRoom(
      TRANSLATION_KINDS,
      this.settings.get(documentTranslationSettings.settings.maxConcurrentJobs),
    );
    return [
      ...(files ? RENDER_KINDS.filter((kind) => kind !== VISUAL || visuals) : []),
      ...(translations ? TRANSLATION_KINDS : []),
    ];
  }

  private hasRoom(kinds: readonly FileGenerationKind[], limit: number): boolean {
    return kinds.reduce((sum, kind) => sum + (this.running.get(kind) ?? 0), 0) < limit;
  }

  private launch(id: string, kind: FileGenerationKind, startedAt: Date): void {
    this.running.set(kind, (this.running.get(kind) ?? 0) + 1);
    const attempt = { startedAt, stop: new AbortController() };
    this.attempts.set(id, attempt);
    void this.runner.run(id, startedAt, attempt.stop.signal).finally(() => {
      if (this.attempts.get(id) === attempt) {
        this.attempts.delete(id);
      }
      this.running.set(kind, (this.running.get(kind) ?? 1) - 1);
      if (!this.stopped) {
        void this.pump();
      }
    });
  }

  /** The attempt loses the row, so whatever it still produces is discarded. False when that could not be done. */
  private async handBack(id: string, attempt: Date): Promise<boolean> {
    try {
      if (await this.repository.releaseAttempt(id, attempt)) {
        this.logger.log(`stop: handed back job ${id}`);
      }
      return true;
    } catch (error: unknown) {
      // The stuck-job sweep of the next server takes it.
      this.logger.warn(`stop: ${id} - ${String(error)}`);
      return false;
    }
  }

  private async sweepStuck(now: Date, kinds: FileGenerationKind[], limitMs: number): Promise<void> {
    const graceMs = this.settings.get(FILE_GENERATION_SETTINGS.stuckJobGraceSeconds) * 1000;
    const before = new Date(now.getTime() - limitMs - graceMs);
    const attempts = this.settings.get(FILE_GENERATION_SETTINGS.maxJobAttempts);
    const ids = await this.repository.findStaleIds(
      RUNNING_STATUSES,
      before,
      FILE_ASSET_SWEEP_BATCH,
      kinds,
    );
    for (const id of ids) {
      const requeued = await this.repository.countFlaggedEvents(id, 'requeued');
      if (requeued + 1 >= attempts) {
        await this.expire(id, RUNNING_STATUSES, before, now);
        continue;
      }
      const taken = await this.repository.transitionStale(id, RUNNING_STATUSES, before, {
        status: FileGenerationStatus.QUEUED,
        startedAt: null,
      });
      if (taken) {
        this.logger.warn(`sweep: requeued stuck job ${id}`);
        await this.repository.createEvent({
          generationId: id,
          status: 'QUEUED',
          payloadJson: { requeued: true },
        });
      }
    }
  }

  private async sweepWaiting(now: Date): Promise<void> {
    const minutes = this.settings.get(FILE_GENERATION_SETTINGS.maxQueueMinutes);
    const before = new Date(now.getTime() - minutes * 60_000);
    const waiting = [FileGenerationStatus.QUEUED];
    for (const id of await this.repository.findStaleIds(waiting, before, FILE_ASSET_SWEEP_BATCH)) {
      await this.expire(id, waiting, before, now);
    }
  }

  private async expire(
    id: string,
    statuses: FileGenerationStatus[],
    before: Date,
    now: Date,
  ): Promise<void> {
    const { code, message } = GENERATION_FAILURES.TIMEOUT;
    const holds = await this.allowance.open(id);
    // Its turn never came. One that waits again because it stopped a server did have a turn.
    const isTurnedAway =
      statuses.includes(FileGenerationStatus.QUEUED) &&
      (await this.repository.countFlaggedEvents(id, 'requeued')) === 0;
    const failed = await this.repository.transitionStale(id, statuses, before, {
      status: FileGenerationStatus.FAILED,
      errorCode: code,
      errorMessage: message,
      completedAt: now,
    });
    if (failed) {
      this.logger.warn(`sweep: gave up on job ${id}`);
      await this.allowance.settle(id, 'RELEASE', holds, isTurnedAway, code);
      this.eventsService.publish({
        generationId: id,
        status: 'FAILED',
        errorCode: code,
        errorMessage: message,
      });
    }
  }
}
