import { randomUUID } from 'node:crypto';

import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';

import { currentRoleRunsHighlightPublishing } from '../../../../common/utilities/live-role.utility';
import { HIGHLIGHT_CLIP_STORE_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import { highlightQuotaDay } from '../../contracts/utilities/highlight-quota-day.utility';
import { HIGHLIGHT_YOUTUBE_TIMINGS } from '../constants/highlight-youtube.constants';
import {
  HIGHLIGHT_CLAIM_MISSES_MAX,
  HIGHLIGHT_UPLOADS_GLOBAL,
} from '../constants/highlight-youtube-upload.constants';
import { HighlightProcessingManager } from '../managers/highlight-processing.manager';
import { HighlightUploadManager } from '../managers/highlight-upload.manager';
import { HighlightUploadQueueRepository } from '../repositories/highlight-upload-queue.repository';
import { HighlightYoutubeQuotaRepository } from '../repositories/highlight-youtube-quota.repository';
import type { HighlightYoutubeTimings } from '../types/highlight-google.types';
import type { HighlightUploadCandidate } from '../types/highlight-publication.types';
import type { HighlightPublishingGate } from '../types/highlight-youtube-account.types';
import { orderHighlightUploads } from '../utilities/highlight-upload-schedule.utility';
import { HighlightPublicationEventService } from './highlight-publication-event.service';
import { HighlightUploadExpiryService } from './highlight-upload-expiry.service';
import { HighlightUploadOutcomeService } from './highlight-upload-outcome.service';
import { HighlightYoutubeGateService } from './highlight-youtube-gate.service';
import { HighlightYoutubeRevocationService } from './highlight-youtube-revocation.service';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';
import { HighlightYoutubeVerificationService } from './highlight-youtube-verification.service';
import { HighlightYoutubeVideoDataService } from './highlight-youtube-video-data.service';

/**
 * The upload loop, for LIVE_ROLE api and all only. Each tick does the housekeeping (expiry, status
 * checks, revocations, channel checks, finished events) and starts the due uploads while the gate
 * is open. Shutdown aborts the running uploads and puts them back with their sessions.
 */
@Injectable()
export class HighlightUploaderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HighlightUploaderService.name);
  private readonly owner = randomUUID();
  private readonly shutdown = new AbortController();
  private readonly inFlight = new Set<Promise<void>>();
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly queue: HighlightUploadQueueRepository,
    private readonly quota: HighlightYoutubeQuotaRepository,
    private readonly sealer: HighlightSecretSealerService,
    private readonly gate: HighlightYoutubeGateService,
    private readonly uploads: HighlightUploadManager,
    private readonly outcomes: HighlightUploadOutcomeService,
    private readonly processing: HighlightProcessingManager,
    private readonly expiry: HighlightUploadExpiryService,
    private readonly revocations: HighlightYoutubeRevocationService,
    private readonly verification: HighlightYoutubeVerificationService,
    private readonly videoData: HighlightYoutubeVideoDataService,
    private readonly events: HighlightPublicationEventService,
    @Inject(HIGHLIGHT_YOUTUBE_TIMINGS) private readonly timings: HighlightYoutubeTimings,
    @Optional()
    @Inject(HIGHLIGHT_CLIP_STORE_PORT)
    private readonly store?: ClipStorePort,
  ) {}

  onModuleInit(): void {
    if (!currentRoleRunsHighlightPublishing()) return;
    this.timer = setInterval(() => void this.tick(), this.timings.tickMs);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    this.shutdown.abort();
    if (this.inFlight.size === 0) return;
    await this.settle();
    await this.queue.releaseOwned(this.owner);
  }

  /**
   * How many uploads this tick started. Without ENCRYPTION_KEY nothing is sent to Google, but old
   * YouTube data is still deleted.
   */
  async tick(now: Date = new Date()): Promise<number> {
    if (this.running || this.shutdown.signal.aborted) return 0;
    this.running = true;
    try {
      if (!this.sealer.isReady()) {
        await this.removeStaleApiData(now);
        return 0;
      }
      await this.housekeeping(now);
      return await this.dispatch(now);
    } catch {
      this.logger.warn('upload pass failed; it runs again on the next tick');
      return 0;
    } finally {
      this.running = false;
    }
  }

  /** Resolves when every started upload has ended. */
  async settle(): Promise<void> {
    await Promise.allSettled(this.inFlight);
  }

  /** Each step on its own: one that fails never stops the others. */
  private async housekeeping(now: Date): Promise<void> {
    await this.step('expiry', () => this.expiry.run(now));
    await this.step('processing', () => this.processing.poll(now));
    await this.step('revocations', () => this.revocations.retryDue(now));
    await this.step('channel checks', () => this.verification.run(now));
    await this.step('video data refresh', () => this.videoData.refresh(now));
    // After the refresh, so an id due today gets its check before it is deleted.
    await this.step('stale video data', () => this.videoData.expire(now));
    await this.step('finished events', () => this.events.flushFinished(now));
  }

  /** What YouTube's storage policy requires even when no token can be opened. */
  private async removeStaleApiData(now: Date): Promise<void> {
    await this.step('stale video data', () => this.videoData.expire(now));
    await this.step('stale channels', () => this.verification.removeUnverifiable(now));
  }

  private async step(name: string, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch {
      this.logger.warn(`upload housekeeping failed: ${name}`);
    }
  }

  private async dispatch(now: Date): Promise<number> {
    if (this.store === undefined || this.inFlight.size >= HIGHLIGHT_UPLOADS_GLOBAL) return 0;
    const gate = await this.gate.openGate();
    if (gate === null) return 0;
    const candidates = await this.queue.listClaimable(now);
    if (candidates.length === 0) return 0;
    const usage = await this.quota.usageFor(highlightQuotaDay(now), [
      ...new Set(candidates.map((candidate) => candidate.userId)),
    ]);
    return this.startInOrder(orderHighlightUploads(candidates, usage), gate, now);
  }

  /** One try per channel and tick: a refused claim means the channel or every slot is busy. */
  private async startInOrder(
    candidates: readonly HighlightUploadCandidate[],
    gate: HighlightPublishingGate,
    now: Date,
  ): Promise<number> {
    const tried = new Set<string | null>();
    let started = 0;
    let missed = 0;
    for (const candidate of candidates) {
      if (this.inFlight.size >= HIGHLIGHT_UPLOADS_GLOBAL) break;
      if (missed >= HIGHLIGHT_CLAIM_MISSES_MAX) break;
      if (tried.has(candidate.accountId)) continue;
      tried.add(candidate.accountId);
      if (await this.queue.claim({ candidate, owner: this.owner, now })) {
        this.launch(candidate.id, gate);
        started += 1;
      } else {
        missed += 1;
      }
    }
    return started;
  }

  private launch(publicationId: string, gate: HighlightPublishingGate): void {
    const task = this.work(publicationId, gate)
      .catch(() => {
        this.logger.error(`publication ${publicationId}: upload run failed; its lease will expire`);
      })
      .finally(() => {
        this.inFlight.delete(task);
      });
    this.inFlight.add(task);
  }

  private async work(publicationId: string, gate: HighlightPublishingGate): Promise<void> {
    const row = await this.queue.findForUpload(publicationId);
    if (row?.leaseOwner !== this.owner) return;
    const run = {
      row,
      gate,
      signal: this.shutdown.signal,
      fence: { id: row.id, generation: row.generation, owner: this.owner },
    };
    try {
      await this.uploads.run(run);
    } catch {
      this.logger.error(`publication ${publicationId}: upload run failed; it is retried later`);
      await this.outcomes.later(run);
    }
  }
}
