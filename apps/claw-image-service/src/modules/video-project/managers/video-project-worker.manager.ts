import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';

import {
  MS_PER_SECOND,
  SWEEP_BATCH,
  VIDEO_CLOCK,
  VIDEO_FILE_KEEPER_PORT,
  VIDEO_PROJECT_STORE,
  VIDEO_SETTINGS,
} from '../constants/video-project-runtime.constants';
import type { VideoSettingsReader } from '../types/video-project-settings.types';
import type { VideoProjectStore } from '../types/video-project-store.types';
import type { FileKeeperPort } from '../types/video-ports.types';
import { addMinutes } from '../utilities/video-project-day.utility';
import { VideoProjectRunnerManager } from './video-project-runner.manager';

/**
 * The only thing that starts a run: every few seconds it picks projects that need a worker (queued, or running with
 * an expired lease after a crash) and runs up to `workerConcurrency` of them at once. It also closes drafts nobody
 * started and deletes kept shots whose days are over. Starting a project calls `kick` so it does not wait for a tick.
 */
@Injectable()
export class VideoProjectWorkerManager implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(VideoProjectWorkerManager.name);
  private readonly running = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private ticking = false;

  constructor(
    @Inject(VIDEO_PROJECT_STORE) private readonly store: VideoProjectStore,
    @Inject(VIDEO_SETTINGS) private readonly settings: VideoSettingsReader,
    @Inject(VIDEO_CLOCK) private readonly clock: () => Date,
    @Inject(VIDEO_FILE_KEEPER_PORT) private readonly files: FileKeeperPort,
    private readonly runner: VideoProjectRunnerManager,
  ) {}

  onApplicationBootstrap(): void {
    const every = Math.max(1, this.settings.read().workerTickSeconds) * MS_PER_SECOND;
    this.timer = setInterval(() => void this.tick(), every);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
  }

  /** Runs one project now (called right after Start). */
  kick(projectId: string): void {
    this.launch(projectId);
  }

  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const settings = this.settings.read();
      const room = settings.workerConcurrency - this.running.size;
      if (room > 0) {
        const waiting = await this.store.findNeedingWorker(this.clock(), room + this.running.size);
        for (const project of waiting) {
          if (this.running.size >= settings.workerConcurrency) break;
          this.launch(project.id);
        }
      }
      await this.closeStaleDrafts(settings.draftReleaseMinutes);
      await this.purgeKeptShots();
    } catch (error: unknown) {
      this.logger.error('worker tick failed', error);
    } finally {
      this.ticking = false;
    }
  }

  private launch(projectId: string): void {
    if (this.running.has(projectId)) return;
    this.running.add(projectId);
    void this.runner.run(projectId).finally(() => this.running.delete(projectId));
  }

  /** A draft nobody started never held anything, so closing it moves no money. */
  private async closeStaleDrafts(draftReleaseMinutes: number): Promise<void> {
    const now = this.clock();
    const stale = await this.store.findExpiredDrafts(
      addMinutes(now, -draftReleaseMinutes),
      SWEEP_BATCH,
    );
    for (const draft of stale) {
      await this.store.closeExpiredDraft(draft.id, now);
    }
  }

  private async purgeKeptShots(): Promise<void> {
    const expired = await this.store.findKeptShotsExpired(this.clock(), SWEEP_BATCH);
    const gone: string[] = [];
    for (const shot of expired) {
      if (
        shot.outputFileId === null ||
        (await this.files.deleteFile(shot.userId, shot.outputFileId))
      ) {
        gone.push(shot.id);
      }
    }
    if (gone.length > 0) await this.store.forgetPurgedShots(gone);
  }
}
