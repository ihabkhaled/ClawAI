import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';

import { HighlightErrorCode } from '@claw/shared-types';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';

import { HIGHLIGHT_MEDIA_ROOT } from '../../media/constants/highlight-media.constants';
import { currentRoleRunsHighlightEngine } from '../../../../common/utilities/live-role.utility';
import {
  HIGHLIGHT_UPLOAD_CHECK_COPY_PURGE_MS,
  HIGHLIGHT_UPLOAD_CHECK_COPY_STALE_MS,
  HIGHLIGHT_UPLOAD_CHECK_LEASE_MS,
  HIGHLIGHT_UPLOAD_CHECK_POLL_MS,
  HIGHLIGHT_UPLOAD_CHECK_RENEW_MS,
  HIGHLIGHT_UPLOAD_CHECK_SHUTDOWN_WAIT_MS,
} from '../constants/highlight-upload-check.constants';
import { HighlightUploadCheckCopyAdapter } from '../adapters/highlight-upload-check-copy.adapter';
import { HighlightUploadCheckRepository } from '../repositories/highlight-upload-check.repository';
import type {
  HighlightUploadCheckOutcome,
  HighlightUploadClaim,
} from '../types/highlight-upload-check.types';
import { highlightUploadRetryDelayMs } from '../utilities/highlight-upload-check-plan.utility';
import { HighlightUploadCheckService } from './highlight-upload-check.service';

/**
 * The worker's loop over queued upload checks (ADR-259). Runs only where the Highlight engine runs
 * (`highlight-worker` and the single-process `all`). Every few seconds it claims at most ONE check
 * (one at a time per replica: a scan and a probe of a multi-GB file is heavy), under a lease it keeps renewing, and
 * writes the outcome with its fence. A lost lease aborts the run and writes nothing. The API only queues
 * (status VALIDATING with the caller's limits) and later hands the token out; it never reads these bytes.
 */
@Injectable()
export class HighlightUploadCheckLoopService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(HighlightUploadCheckLoopService.name);
  private readonly owner = `${hostname()}:${String(process.pid)}:${randomUUID().slice(0, 8)}`;
  private readonly shutdown = new AbortController();
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<boolean> | undefined;
  private lastPurgeAt = 0;

  constructor(
    private readonly repository: HighlightUploadCheckRepository,
    private readonly check: HighlightUploadCheckService,
    private readonly copies: HighlightUploadCheckCopyAdapter,
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
  ) {}

  onApplicationBootstrap(): void {
    if (!currentRoleRunsHighlightEngine()) {
      this.logger.log('upload checks run in the highlight worker, not in this role');
      return;
    }
    this.timer = setInterval(() => void this.tick(), HIGHLIGHT_UPLOAD_CHECK_POLL_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    this.shutdown.abort(new Error('shutdown'));
    const running = this.running;
    if (running === undefined) return;
    await Promise.race([
      running.catch(() => false),
      new Promise<void>((resolve) =>
        setTimeout(resolve, HIGHLIGHT_UPLOAD_CHECK_SHUTDOWN_WAIT_MS).unref(),
      ),
    ]);
  }

  /** One pass: claims and runs one check when none is running. True when a check ran. */
  tick(): Promise<boolean> {
    // The API role never checks an upload: it has no business reading these bytes.
    if (!currentRoleRunsHighlightEngine()) return Promise.resolve(false);
    if (this.running !== undefined || this.shutdown.signal.aborted) return Promise.resolve(false);
    this.purgeStaleCopies();
    const run = this.claimAndRun()
      .catch(() => {
        this.logger.warn('an upload check pass failed');
        return false;
      })
      .finally(() => {
        this.running = undefined;
      });
    this.running = run;
    return run;
  }

  /** Stale private copies (a crashed worker's) are looked for on the tick, at most every few minutes. */
  private purgeStaleCopies(): void {
    if (Date.now() - this.lastPurgeAt < HIGHLIGHT_UPLOAD_CHECK_COPY_PURGE_MS) return;
    this.lastPurgeAt = Date.now();
    void Promise.resolve(
      this.copies.purgeStale(this.root, HIGHLIGHT_UPLOAD_CHECK_COPY_STALE_MS),
    ).catch(() => {
      this.logger.warn('stale private copies of uploads could not be looked for');
    });
  }

  private async claimAndRun(): Promise<boolean> {
    const claim = await this.repository.claimNext(this.owner, HIGHLIGHT_UPLOAD_CHECK_LEASE_MS);
    if (claim === null) return false;
    const own = new AbortController();
    const stop = (): void => own.abort(this.shutdown.signal.reason);
    this.shutdown.signal.addEventListener('abort', stop, { once: true });
    // A shutdown that came while the claim was being taken fires no event: look now.
    if (this.shutdown.signal.aborted) stop();
    const renewal = setInterval(() => {
      void this.repository
        .renew(claim, this.owner, HIGHLIGHT_UPLOAD_CHECK_LEASE_MS)
        .then((kept) => {
          if (!kept) own.abort(new Error('lease lost'));
        })
        .catch(() => null);
    }, HIGHLIGHT_UPLOAD_CHECK_RENEW_MS);
    let outcome: HighlightUploadCheckOutcome;
    try {
      outcome = await this.check.run(claim, own.signal);
    } catch {
      // An aborted run (lease lost, shutdown) or an unexpected fault: never a pass.
      outcome = own.signal.aborted ? { kind: 'DROPPED' } : { kind: 'RETRY' };
    } finally {
      clearInterval(renewal);
      this.shutdown.signal.removeEventListener('abort', stop);
    }
    await this.settle(claim, outcome);
    return true;
  }

  private async settle(
    claim: HighlightUploadClaim,
    outcome: HighlightUploadCheckOutcome,
  ): Promise<void> {
    if (outcome.kind === 'PASSED') {
      if (await this.repository.pass(claim, this.owner, outcome.facts)) {
        this.logger.log(`upload check ${claim.id}: passed`);
      }
    } else if (outcome.kind === 'REFUSED') {
      await this.refuse(claim, outcome.code);
    } else if (outcome.kind === 'RETRY') {
      const delay = highlightUploadRetryDelayMs(
        claim.attempts,
        claim.queuedAt,
        new Date(),
        claim.sizeBytes,
      );
      if (delay === null) {
        // The scanner stayed unavailable for the whole window.
        await this.refuse(claim, HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE);
      } else {
        await this.repository.retryLater(claim, this.owner, delay);
      }
    } else if (this.shutdown.signal.aborted) {
      // Handed back at shutdown: the next claim is not made to wait for the lease.
      await this.repository.retryLater(claim, this.owner, 0);
    }
  }

  /** Writes a refusal and logs it once: the id and the code only, never a file name or a signature. */
  private async refuse(claim: HighlightUploadClaim, code: HighlightErrorCode): Promise<void> {
    if (await this.repository.refuse(claim, this.owner, code)) {
      this.logger.warn(`upload check ${claim.id}: refused (${code})`);
    }
  }
}
