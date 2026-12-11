import { HighlightErrorCode } from '@claw/shared-types';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';

import { currentRoleRunsHighlightEngine } from '../../../../common/utilities/live-role.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';
import {
  HIGHLIGHT_CLIP_EDIT_MAX_ATTEMPTS,
  HIGHLIGHT_CLIP_EDIT_POLL_MS,
  HIGHLIGHT_CLIP_EDIT_RENEW_MS,
  HIGHLIGHT_CLIP_EDIT_SHUTDOWN_WAIT_MS,
} from '../constants/highlight-clip-edit.constants';
import { HighlightClipEditManager } from '../managers/highlight-clip-edit.manager';
import { HighlightClipEditQueueRepository } from '../repositories/highlight-clip-edit-queue.repository';
import type { HighlightClaimedEdit } from '../types/highlight-clip-edit.types';

/** Another try cannot change these. */
const FINAL_CODES: ReadonlySet<HighlightErrorCode> = new Set([
  HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY,
  HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED,
  HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
]);

/**
 * The worker's loop over queued re-cuts (ADR-280). Runs only where the Highlight engine runs, one at
 * a time per replica, under a lease it keeps renewing. A shutdown hands the re-cut back.
 */
@Injectable()
export class HighlightClipEditLoopService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(HighlightClipEditLoopService.name);
  private readonly shutdown = new AbortController();
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly queue: HighlightClipEditQueueRepository,
    private readonly edits: HighlightClipEditManager,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.edits.isReady() || !currentRoleRunsHighlightEngine()) return;
    this.timer = setInterval(() => void this.tick(), HIGHLIGHT_CLIP_EDIT_POLL_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    this.shutdown.abort(new Error('shutdown'));
    await Promise.race([
      this.running,
      new Promise<void>((resolve) =>
        setTimeout(resolve, HIGHLIGHT_CLIP_EDIT_SHUTDOWN_WAIT_MS).unref(),
      ),
    ]);
  }

  /** One pass: claims and renders one re-cut when none is running. */
  tick(): Promise<void> {
    if (this.running !== undefined) return this.running;
    if (this.shutdown.signal.aborted) return Promise.resolve();
    const run = this.claimAndRun()
      .catch(() => {
        this.logger.warn('a clip re-cut pass failed');
      })
      .finally(() => {
        this.running = undefined;
      });
    this.running = run;
    return run;
  }

  private async claimAndRun(): Promise<void> {
    const edit = await this.queue.claimNext(new Date());
    if (edit === null) return;
    // Its worker died every time (out of memory, a crash): stop feeding it to the next one.
    if (edit.attempts > HIGHLIGHT_CLIP_EDIT_MAX_ATTEMPTS) {
      await this.queue.fail(edit, HighlightErrorCode.HIGHLIGHT_RENDER_FAILED);
      return;
    }
    const lost = new AbortController();
    const renewal = setInterval(() => {
      void this.queue
        .renew(edit, new Date())
        .then((kept) => {
          if (!kept) lost.abort(new Error('lease lost'));
        })
        .catch(() => null);
    }, HIGHLIGHT_CLIP_EDIT_RENEW_MS);
    try {
      await this.edits.run(edit, AbortSignal.any([this.shutdown.signal, lost.signal]));
    } catch (error: unknown) {
      await this.settleFailure(edit, error);
    } finally {
      clearInterval(renewal);
    }
  }

  private async settleFailure(edit: HighlightClaimedEdit, error: unknown): Promise<void> {
    if (this.shutdown.signal.aborted) {
      await this.queue.release(edit);
      return;
    }
    const code =
      error instanceof HighlightError ? error.code : HighlightErrorCode.HIGHLIGHT_RENDER_FAILED;
    if (!FINAL_CODES.has(code) && edit.attempts < HIGHLIGHT_CLIP_EDIT_MAX_ATTEMPTS) {
      await this.queue.release(edit);
      return;
    }
    this.logger.warn(`clip re-cut failed editId=${edit.id} code=${code}`);
    await this.queue.fail(
      edit,
      code === HighlightErrorCode.HIGHLIGHT_ASSET_MISSING
        ? HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED
        : code,
    );
  }
}
