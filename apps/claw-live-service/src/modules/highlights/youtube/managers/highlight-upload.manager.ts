import { Inject, Injectable, Optional } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HIGHLIGHT_CLIP_STORE_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import { highlightQuotaDay } from '../../contracts/utilities/highlight-quota-day.utility';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import { HighlightYoutubeUploadClient } from '../clients/highlight-youtube-upload.client';
import {
  HIGHLIGHT_UNCOUNTED_SESSION_FAILURES,
  HIGHLIGHT_UPLOAD_LEASE_MS,
  HIGHLIGHT_UPLOAD_MAX_SESSIONS,
} from '../constants/highlight-youtube-upload.constants';
import { HighlightQuotaReservation } from '../enums/highlight-quota-reservation.enum';
import { HighlightSessionResultKind } from '../enums/highlight-session-result-kind.enum';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import { HighlightPublishSourceRepository } from '../repositories/highlight-publish-source.repository';
import { HighlightUploadQueueRepository } from '../repositories/highlight-upload-queue.repository';
import { HighlightYoutubeQuotaRepository } from '../repositories/highlight-youtube-quota.repository';
import type { HighlightPublicationPatch } from '../types/highlight-publication.types';
import type {
  HighlightOpenedSession,
  HighlightUploadFile,
  HighlightUploadRun,
  HighlightUploadSessionInput,
} from '../types/highlight-upload.types';
import { highlightReadRange } from '../utilities/highlight-clip-bytes.utility';
import { isHighlightFinalDispatched } from '../utilities/highlight-publication-state.utility';
import { highlightSessionAad } from '../utilities/highlight-youtube-aad.utility';
import { highlightUploadMetadata } from '../utilities/highlight-youtube-upload.utility';
import { HighlightPublicationScheduleService } from '../services/highlight-publication-schedule.service';
import { HighlightUploadCheckService } from '../services/highlight-upload-check.service';
import { HighlightUploadOutcomeService } from '../services/highlight-upload-outcome.service';
import { HighlightYoutubeGateService } from '../services/highlight-youtube-gate.service';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';
import { HighlightYoutubeTokenService } from '../services/highlight-youtube-token.service';
import { HighlightUploadSessionManager } from './highlight-upload-session.manager';

/**
 * One claimed upload, from its checks to its outcome. A new session is a new videos.insert call:
 * it is counted against the quota first, at most three per upload, and never opened once the last
 * chunk of an earlier one was sent. A scheduled upload that starts too late is moved first
 * (ADR-313); its old session holds the old time, so it is dropped with it. After a last chunk, only
 * YouTube's own "incomplete" allows that.
 */
@Injectable()
export class HighlightUploadManager {
  constructor(
    private readonly queue: HighlightUploadQueueRepository,
    private readonly quota: HighlightYoutubeQuotaRepository,
    private readonly sources: HighlightPublishSourceRepository,
    private readonly client: HighlightYoutubeUploadClient,
    private readonly sessions: HighlightUploadSessionManager,
    private readonly checks: HighlightUploadCheckService,
    private readonly outcomes: HighlightUploadOutcomeService,
    private readonly gate: HighlightYoutubeGateService,
    private readonly tokens: HighlightYoutubeTokenService,
    private readonly sealer: HighlightSecretSealerService,
    private readonly schedule: HighlightPublicationScheduleService,
    @Optional()
    @Inject(HIGHLIGHT_CLIP_STORE_PORT)
    private readonly store?: ClipStorePort,
  ) {}

  async run(run: HighlightUploadRun): Promise<void> {
    const dispatched = isHighlightFinalDispatched(run.row);
    // After the last chunk only YouTube is asked; nothing is sent, so nothing is re-checked.
    if (!dispatched && !(await this.checks.passes(run))) return;
    if (!dispatched && !(await this.keepsSpacing(run))) return;
    let opened = this.storedSession(run);
    if (opened === null && dispatched) return this.outcomes.unknown(run);
    for (let attempt = 0; attempt < HIGHLIGHT_UPLOAD_MAX_SESSIONS; attempt += 1) {
      opened ??= await this.openSession(run);
      if (opened === null) return;
      const result = await this.sessions.run(this.sessionInput(run, opened, dispatched));
      if (result.kind !== HighlightSessionResultKind.EXPIRED) {
        return this.outcomes.settle(run, result);
      }
      opened = null;
      const cleared = { uploadSessionCipher: null, bytesSent: 0n };
      if (!(await this.write(run, cleared))) return;
      run.row = { ...run.row, ...cleared };
      if (!(await this.keepsSpacing(run))) return;
    }
    await this.outcomes.fail(run, HighlightErrorCode.HIGHLIGHT_YOUTUBE_FAILED);
  }

  /**
   * Only while no video can exist: the last chunk unsent, or YouTube said the upload is
   * incomplete. Then dropping the session is safe. False when the lease is lost.
   */
  private async keepsSpacing(run: HighlightUploadRun): Promise<boolean> {
    if (!this.schedule.isLate(run.row, run.gate.policy, new Date())) return true;
    const moved = await this.schedule.moveLate(run);
    if (moved === null) return false;
    run.row = { ...run.row, ...moved };
    return true;
  }

  private storedSession(run: HighlightUploadRun): HighlightOpenedSession | null {
    if (run.row.uploadSessionCipher === null) return null;
    const sessionUrl = this.sealer.open(
      run.row.uploadSessionCipher,
      highlightSessionAad(run.row.userId, run.row.id),
    );
    return sessionUrl === null ? null : { sessionUrl, resume: true };
  }

  /** Null when no session was opened; the row has then been settled or the lease is lost. */
  private async openSession(run: HighlightUploadRun): Promise<HighlightOpenedSession | null> {
    const accessToken = await this.prepare(run);
    if (accessToken === null) return null;
    const file = await this.file(run);
    if (file === null) return null;
    const reservation = await this.quota.reserve({
      userId: run.row.userId,
      day: highlightQuotaDay(new Date()),
      projectCap: run.gate.policy.youtubeDailyInsertCap,
      userCap: run.gate.policy.userDailyUploadCap,
    });
    if (reservation !== HighlightQuotaReservation.RESERVED) {
      await this.outcomes.quotaRefused(run, reservation);
      return null;
    }
    const counted = {
      attempts: run.row.attempts + 1,
      totalBytes: BigInt(file.totalBytes),
      bytesSent: 0n,
      uploadSessionCipher: null,
    };
    if (!(await this.write(run, counted))) return null;
    run.row = { ...run.row, ...counted };
    return this.startSession(run, accessToken, file);
  }

  private async prepare(run: HighlightUploadRun): Promise<string | null> {
    if (run.row.attempts >= HIGHLIGHT_UPLOAD_MAX_SESSIONS) {
      await this.outcomes.fail(run, HighlightErrorCode.HIGHLIGHT_YOUTUBE_FAILED);
      return null;
    }
    const token = await this.tokens.accessToken(run.row.accountId ?? '', false);
    if (token.kind === HighlightYoutubeResultKind.OK) return token.value;
    await this.outcomes.failure(run, token.failure);
    return null;
  }

  private async startSession(
    run: HighlightUploadRun,
    accessToken: string,
    file: HighlightUploadFile,
  ): Promise<HighlightOpenedSession | null> {
    const started = await this.client.startSession({
      accessToken,
      metadata: highlightUploadMetadata(run.row),
      notifySubscribers: run.row.notifySubscribers,
      totalBytes: file.totalBytes,
      signal: run.signal,
    });
    if (started.kind === HighlightYoutubeResultKind.FAILED) {
      await this.sessionRefused(run, started.failure);
      return null;
    }
    const cipher = this.sealer.seal(started.value, highlightSessionAad(run.row.userId, run.row.id));
    if (!(await this.write(run, { uploadSessionCipher: cipher }))) return null;
    run.row = { ...run.row, uploadSessionCipher: cipher };
    return { sessionUrl: started.value, resume: false };
  }

  /** A 401 gets one refresh and a later try; a grant that cannot refresh asks for a reconnect. */
  private async sessionRefused(
    run: HighlightUploadRun,
    failure: HighlightYoutubeFailure,
  ): Promise<void> {
    const uncounted = HIGHLIGHT_UNCOUNTED_SESSION_FAILURES.has(failure);
    if (uncounted && !(await this.write(run, { attempts: run.row.attempts - 1 }))) return;
    if (failure !== HighlightYoutubeFailure.AUTH) return this.outcomes.failure(run, failure);
    const refreshed = await this.tokens.accessToken(run.row.accountId ?? '', true);
    return refreshed.kind === HighlightYoutubeResultKind.FAILED
      ? this.outcomes.failure(run, refreshed.failure)
      : this.outcomes.later(run);
  }

  private async file(run: HighlightUploadRun): Promise<HighlightUploadFile | null> {
    const assetId = run.row.rendition.videoAssetId;
    const file = assetId === null ? null : await this.sources.findVideoFile(run.row.jobId, assetId);
    if (file !== null && file.totalBytes > 0) return file;
    await this.outcomes.fail(run, HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
    return null;
  }

  private sessionInput(
    run: HighlightUploadRun,
    session: HighlightOpenedSession,
    dispatched: boolean,
  ): HighlightUploadSessionInput {
    const totalBytes = Number(run.row.totalBytes ?? 0n);
    let checked = !dispatched;
    return {
      // Only the stored session of a run whose last chunk was sent: a session opened now is new.
      mustRestart: () =>
        dispatched && session.resume && this.schedule.isLate(run.row, run.gate.policy, new Date()),
      // Asked before every chunk. The download time ends an upload at the next chunk (ADR-249);
      // a run that only had to ask checks everything before it sends again.
      maySend: async () => {
        if (isHighlightResultsExpired(run.row.job, new Date())) {
          await this.outcomes.fail(run, HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED);
          return false;
        }
        checked ||= await this.checks.passes(run);
        return checked;
      },
      sessionUrl: session.sessionUrl,
      resume: session.resume,
      totalBytes,
      savedBytes: Number(run.row.bytesSent),
      finalDispatched: isHighlightFinalDispatched(run.row),
      signal: run.signal,
      readChunk: (start, end) => this.readChunk(run, totalBytes, start, end),
      accessToken: (force) => this.tokens.accessToken(run.row.accountId ?? '', force),
      saveProgress: async (bytesSent) => {
        const saved = await this.write(run, { bytesSent: BigInt(bytesSent) });
        if (saved) run.row = { ...run.row, bytesSent: BigInt(bytesSent) };
        return saved;
      },
      keepGoing: async () => (await this.gate.openGate()) !== null,
    };
  }

  private async readChunk(
    run: HighlightUploadRun,
    totalBytes: number,
    start: number,
    end: number,
  ): Promise<Uint8Array<ArrayBuffer> | null> {
    const assetId = run.row.rendition.videoAssetId;
    const file = assetId === null ? null : await this.sources.findVideoFile(run.row.jobId, assetId);
    return this.store === undefined || file?.totalBytes !== totalBytes
      ? null
      : highlightReadRange(this.store, file, { start, end });
  }

  /** A fenced write that also renews the lease. */
  private write(run: HighlightUploadRun, patch: HighlightPublicationPatch): Promise<boolean> {
    return this.queue.write(run.fence, {
      ...patch,
      leaseExpiresAt: new Date(Date.now() + HIGHLIGHT_UPLOAD_LEASE_MS),
    });
  }
}
