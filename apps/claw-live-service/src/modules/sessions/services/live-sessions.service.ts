import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

import { LiveErrorCode } from '../../../common/enums/live-error-code.enum';
import {
  LiveCapability,
  LiveMode,
  LiveSessionState,
  LiveSourceKind,
  type LiveStream,
  type LiveViewerSession,
} from '../../../generated/prisma';
import { LIVE_ACCESS_REVOKED_REASON } from '../../access/constants/live-access.constants';
import { LiveAccessService } from '../../access/services/live-access.service';
import type { LiveAccessGrant } from '../../access/types/live-access.types';
import { toRecordedLengthLimit } from '../../access/utilities/live-plan-limits.utility';
import { BillingService } from '../../billing/services/billing.service';
import { NO_RUN_CAPABILITIES } from '../../processing/constants/processing.constants';
import { RunCoordinatorService } from '../../processing/services/run-coordinator.service';
import { LivePolicyService } from '../../policy/services/live-policy.service';
import type { ActiveLivePolicy } from '../../policy/types/live-policy.types';
import { SourcesService } from '../../sources/services/sources.service';
import type { SourceResolution } from '../../sources/types/source-resolution.types';
import {
  LIVE_CLOSED_SESSION_STATES,
  LIVE_PLAYBACK_PATH_PREFIX,
  LIVE_PLAYBACK_PATH_SUFFIX,
  LIVE_PRESENCE_STALE_MS,
} from '../constants/live-session.constants';
import type {
  ApproveCreditsBody,
  CreateSessionBody,
  HeartbeatBody,
  UpdateSessionBody,
} from '../dto/live-session.dto';
import { LiveCloseTokenManager } from '../managers/live-close-token.manager';
import { LiveHeartbeatManager } from '../managers/live-heartbeat.manager';
import { LivePresenceManager } from '../managers/live-presence.manager';
import { LiveSessionAdmissionManager } from '../managers/live-session-admission.manager';
import { LiveSessionDetachManager } from '../managers/live-session-detach.manager';
import { LiveSessionPresenterManager } from '../managers/live-session-presenter.manager';
import { LiveSessionRepository } from '../repositories/live-session.repository';
import type {
  LiveCloseView,
  LiveHeartbeatView,
  LivePlatformView,
  LiveSessionCreatedView,
  LiveSessionStateView,
  LiveSourceResolutionView,
} from '../types/live-session.types';
import { playbackPath, readBeaconToken } from '../utilities/live-beacon.utility';
import { summaryResolution } from '../utilities/live-summary.utility';

/**
 * Viewer sessions: start/attach, heartbeat, approval, language/mode change, close. Everything that
 * starts or continues analysis asks LiveAccessService first; closing a session never does.
 */
@Injectable()
export class LiveSessionsService {
  constructor(
    private readonly policies: LivePolicyService,
    private readonly sources: SourcesService,
    private readonly coordinator: RunCoordinatorService,
    private readonly sessions: LiveSessionRepository,
    private readonly admission: LiveSessionAdmissionManager,
    private readonly heartbeats: LiveHeartbeatManager,
    private readonly presence: LivePresenceManager,
    private readonly detacher: LiveSessionDetachManager,
    private readonly closeTokens: LiveCloseTokenManager,
    private readonly presenter: LiveSessionPresenterManager,
    private readonly billing: BillingService,
    private readonly access: LiveAccessService,
  ) {}

  /** No DB write and no URL in the answer, so a PRIVATE url is never echoed anywhere. */
  async resolve(url: string, userId: string): Promise<LiveSourceResolutionView> {
    const grant = await this.access.requireNewWork(userId, await this.policies.active());
    const resolution = await this.sources.resolve(url, userId, toRecordedLengthLimit(grant));
    return {
      sourceKind: resolution.sourceKind,
      capability: resolution.capability,
      embedUrl: resolution.embedUrl,
      reasonCode: resolution.reasonCode,
      ...this.platformView(resolution),
      durationSeconds: resolution.durationSeconds,
    };
  }

  async create(userId: string, body: CreateSessionBody): Promise<LiveSessionCreatedView> {
    const policy = await this.policies.active();
    const grant = await this.access.requireNewWork(userId, policy);
    const resolved = await this.sources.resolve(body.url, userId, toRecordedLengthLimit(grant));
    const resolution = body.summarize ? summaryResolution(resolved, userId) : resolved;
    // PLAYER_ONLY and LINK_ONLY: recorded as UNSUPPORTED, no run, no admission, no billing.
    if (NO_RUN_CAPABILITIES.includes(resolution.capability)) {
      const stream = await this.sources.upsertStream(resolution);
      const session = await this.sessions.create({
        userId,
        streamId: stream.id,
        language: body.language,
        mode: body.mode,
        state: LiveSessionState.UNSUPPORTED,
        policyVersion: policy.version,
      });
      return this.created(session, stream, resolution);
    }
    return this.createAnalysed(userId, body, policy, resolution, grant);
  }

  async heartbeat(
    sessionId: string,
    userId: string,
    body: HeartbeatBody,
  ): Promise<LiveHeartbeatView> {
    const session = await this.owned(sessionId, userId);
    // A finished session consumes nothing: its view needs no permission.
    if (!this.isRunning(session)) return this.heartbeats.beat(session, body);
    const decision = await this.access.runningDecision(userId);
    if (decision.allowed) return this.heartbeats.beat(session, body);
    // Access is gone: what was delivered is settled and the session leaves its run.
    await this.detacher.detach(session, LIVE_ACCESS_REVOKED_REASON);
    const view = await this.heartbeats.beat(await this.owned(sessionId, userId), body);
    return { ...view, accessReason: decision.reason };
  }

  async approveCredits(
    sessionId: string,
    userId: string,
    body: ApproveCreditsBody,
  ): Promise<LiveSessionStateView> {
    const session = await this.owned(sessionId, userId);
    this.assertOpen(session);
    await this.access.requireNewWork(userId, await this.policies.active());
    const resumable: LiveSessionState[] = [
      LiveSessionState.CREDITS_REQUIRED,
      LiveSessionState.EXHAUSTED,
    ];
    const cap = body.spendingCapMicroUsd === undefined ? null : BigInt(body.spendingCapMicroUsd);
    await this.sessions.approve(session.id, new Date(), cap, resumable.includes(session.state));
    return this.stateView(await this.owned(sessionId, userId));
  }

  async update(
    sessionId: string,
    userId: string,
    body: UpdateSessionBody,
  ): Promise<LiveSessionStateView> {
    const session = await this.owned(sessionId, userId);
    this.assertOpen(session);
    await this.access.requireNewWork(userId, await this.policies.active());
    if (body.language !== undefined && body.language !== session.language) {
      await this.sessions.updateLanguage(session.id, body.language);
    }
    const modeChange = body.mode !== undefined && body.mode !== session.mode;
    // A summary's mode is fixed like a capture's: a new run would restart its billed media count
    // (push security review 2026-11-25).
    const fixedMode = session.summary || (await this.isCapture(session));
    if (modeChange && session.runId !== null && !fixedMode) {
      await this.switchRun(session, body.mode ?? session.mode);
    }
    return this.stateView(await this.owned(sessionId, userId));
  }

  async close(sessionId: string, userId: string): Promise<LiveSessionStateView> {
    const session = await this.owned(sessionId, userId);
    await this.detacher.detach(session, 'CLOSED');
    return this.stateView(await this.owned(sessionId, userId));
  }

  /** navigator.sendBeacon close: no Bearer header, the signed close token proves ownership. */
  async closeWithToken(sessionId: string, request: Request): Promise<LiveCloseView> {
    const token = await readBeaconToken(request);
    const claims = token === null ? null : this.closeTokens.verify(token, sessionId);
    if (!claims) {
      throw new UnauthorizedException({
        message: 'Invalid close token',
        errorCode: LiveErrorCode.LIVE_CLOSE_TOKEN_INVALID,
      });
    }
    const session = await this.sessions.findOwned(sessionId, claims.userId);
    return !session ? { closed: false } : { closed: await this.detacher.detach(session, 'CLOSED') };
  }

  private async createAnalysed(
    userId: string,
    body: CreateSessionBody,
    policy: ActiveLivePolicy,
    resolution: SourceResolution,
    grant: LiveAccessGrant,
  ): Promise<LiveSessionCreatedView> {
    const maxSessions = grant.limits.maxConcurrentSessions;
    this.admission.assertProcessingAllowed(policy);
    this.admission.assertAttestation(resolution, body.attestRights);

    await this.admission.assertLimits(userId, policy, maxSessions);
    await this.admission.assertCapacity();
    const stream = await this.sources.upsertStream(resolution);
    await this.assertMayStartWatch(userId, stream.id);
    // Tab audio carries no frames: a capture session always runs AUDIO.
    const capture = resolution.capability === LiveCapability.BROWSER_CAPTURE;
    const mode = capture ? LiveMode.AUDIO : body.mode;
    const { runId } = await this.coordinator.attach({ streamId: stream.id, mode });
    const usage = await this.billing.usage(userId);
    const state =
      usage.freeSecondsUsed < usage.freeSecondsTotal
        ? LiveSessionState.ACTIVE
        : LiveSessionState.CREDITS_REQUIRED;
    const now = new Date();
    // Counted again inside the write, so two creates at once cannot both pass the limit.
    const session = await this.sessions.createWithinLimit(
      {
        userId,
        streamId: stream.id,
        runId,
        language: body.language,
        mode,
        state,
        rightsAttestedAt: body.attestRights ? now : null,
        policyVersion: policy.version,
        lastHeartbeatAt: now,
        summary: body.summarize,
      },
      maxSessions,
    );
    if (session === null) {
      await this.detacher.leaveRun(runId);
      throw this.admission.limitReached();
    }
    if (capture) await this.coordinator.assignCaptureSession(runId, session.id);
    await this.presence.touch(runId, session.id, now.getTime());
    return this.created(session, stream, resolution);
  }

  /**
   * The money limit is asked for a new watch only, never for a running one: a reload of it creates a
   * new session, and a mode switch and an approval never come here.
   */
  private async assertMayStartWatch(userId: string, streamId: string): Promise<void> {
    const since = new Date(Date.now() - LIVE_PRESENCE_STALE_MS);
    if (await this.sessions.isStillWatching(userId, streamId, since)) return;
    await this.admission.assertMayStart(userId);
  }

  /** Mode change = leave the old run (settling what it owes) and attach the run of the new mode. */
  private async switchRun(session: LiveViewerSession, mode: LiveMode): Promise<void> {
    const oldRunId = session.runId;
    if (oldRunId === null) return;
    await this.admission.assertCapacity();
    await this.detacher.settleRemainder(session.id);
    const { runId } = await this.coordinator.attach({ streamId: session.streamId, mode });
    await this.sessions.switchRun(session.id, mode, runId);
    await this.presence.remove(oldRunId, session.id);
    await this.presence.touch(runId, session.id, Date.now());
    await this.detacher.leaveRun(oldRunId);
  }

  private async created(
    session: LiveViewerSession,
    stream: LiveStream,
    resolution: SourceResolution,
  ): Promise<LiveSessionCreatedView> {
    const playable =
      stream.sourceKind === LiveSourceKind.HLS || stream.sourceKind === LiveSourceKind.FIXTURE;
    return {
      sessionId: session.id,
      runId: session.runId,
      streamId: stream.id,
      sourceKind: stream.sourceKind,
      capability: stream.capability,
      embedUrl: resolution.embedUrl,
      ...this.platformView(resolution),
      playbackUrl: playable
        ? playbackPath(LIVE_PLAYBACK_PATH_PREFIX, stream.id, LIVE_PLAYBACK_PATH_SUFFIX)
        : null,
      state: session.state,
      usage: await this.presenter.usage(session),
      closeToken: this.closeTokens.issue(session.id, session.userId),
      summary: session.summary,
      mediaStartAt: await this.mediaStartAt(session),
    };
  }

  /** A summary's media time 0 is its run's start (RecordedChunkSource stamps chunks from it). */
  private async mediaStartAt(session: LiveViewerSession): Promise<number | null> {
    if (!session.summary || session.runId === null) return null;
    const run = await this.sessions.findRun(session.runId);
    return run?.startedAt.getTime() ?? null;
  }

  private platformView(resolution: SourceResolution): LivePlatformView {
    return {
      platform: resolution.platform,
      chatEmbedUrl: resolution.chatEmbedUrl,
      watchUrl: resolution.watchUrl,
      embedNeedsParent: resolution.embedNeedsParent,
      chatNeedsEmbedDomain: resolution.chatNeedsEmbedDomain,
      portrait: resolution.portrait,
    };
  }

  /** A capture session's mode is fixed to AUDIO (its run owns the tab audio). */
  private async isCapture(session: LiveViewerSession): Promise<boolean> {
    const capability = await this.sessions.findStreamCapability(session.streamId);
    return capability === LiveCapability.BROWSER_CAPTURE;
  }

  private async owned(sessionId: string, userId: string): Promise<LiveViewerSession> {
    const session = await this.sessions.findOwned(sessionId, userId);
    if (!session) {
      throw new NotFoundException({
        message: 'Live session not found',
        errorCode: LiveErrorCode.LIVE_SESSION_NOT_FOUND,
      });
    }
    return session;
  }

  private isRunning(session: LiveViewerSession): boolean {
    return session.runId !== null && !LIVE_CLOSED_SESSION_STATES.includes(session.state);
  }

  private assertOpen(session: LiveViewerSession): void {
    if (LIVE_CLOSED_SESSION_STATES.includes(session.state)) {
      throw new NotFoundException({
        message: 'Live session is closed',
        errorCode: LiveErrorCode.LIVE_SESSION_CLOSED,
      });
    }
  }

  private stateView(session: LiveViewerSession): LiveSessionStateView {
    return {
      sessionId: session.id,
      state: session.state,
      language: session.language,
      runId: session.runId,
    };
  }
}
