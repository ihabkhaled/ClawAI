import {
  ConflictException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { ConnectChoiceKind } from '../../../common/enums/connect-choice.enum';
import { ConnectReason } from '../../../common/enums/connect-reason.enum';
import { ConnectRequestErrorCode } from '../../../common/enums/connect-request-error-code.enum';
import { ConnectRequestState } from '../../../common/enums/connect-request-status.enum';
import { ConnectNextStep } from '../../../common/enums/connect-state.enum';
import { InstallPlanGateManager } from '../../installs/managers/install-plan-gate.manager';
import { CONNECT_LIST_LIMIT } from '../constants/connect-requests.constants';
import type { ConnectCreateBody, ConnectDecisionBody } from '../dto/connect-request.dto';
import { ConnectFlowManager } from '../managers/connect-flow.manager';
import { ConnectSettingsManager } from '../managers/connect-settings.manager';
import { PlatformCandidatesManager } from '../managers/platform-candidates.manager';
import { isConnected } from '../utilities/is-connected.utility';
import { ConnectRequestsRepository } from '../repositories/connect-requests.repository';
import { PlatformsRepository } from '../repositories/platforms.repository';
import type {
  ConnectClientTiming,
  ConnectCreateView,
  ConnectDecisionView,
  ConnectRequestRow,
  ConnectRequestView,
  PlatformEntryRecord,
  SignInStart,
} from '../types/connect-request.types';
import { effectiveConnectState } from '../utilities/map-connect-row.utility';
import { entryFacts } from '../utilities/platform-readiness.utility';
import { toConnectView } from '../utilities/to-connect-view.utility';

/**
 * The "connect this platform first" card. A request belongs to one user, one platform and one
 * conversation, and only that user can read or decide it: every lookup is by (id, user), so another
 * user's id is a 404. The request is closed by the user's answer, by the sign-in finishing, or by its
 * deadline; a turn that waits on it holds nothing here.
 */
@Injectable()
export class ConnectRequestsService {
  private readonly logger = new Logger(ConnectRequestsService.name);

  constructor(
    private readonly requests: ConnectRequestsRepository,
    private readonly platforms: PlatformsRepository,
    private readonly candidates: PlatformCandidatesManager,
    private readonly flow: ConnectFlowManager,
    private readonly settings: ConnectSettingsManager,
    private readonly planGate: InstallPlanGateManager,
  ) {}

  /** chat-service raises the card. Idempotent per user, platform and conversation. */
  async create(body: ConnectCreateBody): Promise<ConnectCreateView> {
    const settings = await this.settings.load();
    if (!settings.autoSuggest) throw this.notSuggested();
    const entry = await this.candidates.entry(body.slug);
    const facts = entry === null ? null : entryFacts(entry);
    if (entry === null || facts === null) throw this.unavailable();
    // The plan decides before anything is stored; a refusal is a 403 chat-service treats as "no card".
    await this.planGate.resolveInstallCap(body.userId, entry.allowedPlanSlugs);
    const installs = await this.platforms.installsOf(body.userId);
    const install = installs.find((candidate) => candidate.slug === body.slug);
    if (isConnected(facts.authKind, install)) {
      return { state: ConnectRequestState.CONNECTED, request: null, installId: install?.id };
    }
    await this.assertSuggestible(body, facts.authKind);
    const now = new Date();
    const row = await this.requests.open(
      {
        userId: body.userId,
        slug: body.slug,
        conversationId: body.conversationId,
        messageId: body.messageId ?? null,
        surface: body.surface,
        reason: install === undefined ? ConnectReason.NEEDS_INSTALL : ConnectReason.NEEDS_ACCOUNT,
        expiresAt: new Date(now.getTime() + settings.requestTtlMs),
      },
      now,
    );
    this.logger.log(`create: slug=${body.slug} request=${row.id}`);
    return { state: row.status, request: this.view(row, entry, now) };
  }

  /** A platform the user said no to, or one that needs no account, never gets a card. */
  private async assertSuggestible(body: ConnectCreateBody, authKind: AuthKind): Promise<void> {
    const suppressed = await this.requests.suppressedSlugs(body.userId, body.conversationId);
    if (suppressed.has(body.slug) || authKind === AuthKind.NONE) throw this.notSuggested();
  }

  /** The open cards (optionally of one conversation): how a card comes back after a reload. */
  async listPending(userId: string, conversationId?: string): Promise<ConnectRequestView[]> {
    const now = new Date();
    await this.settleConnected(userId, now);
    const rows = await this.requests.listPending(userId, now, CONNECT_LIST_LIMIT, conversationId);
    const views: ConnectRequestView[] = [];
    for (const row of rows) {
      const entry = await this.candidates.entry(row.slug);
      if (entry !== null) views.push(this.view(row, entry, now));
    }
    return views;
  }

  /** What the browser needs to know about when to ask again and how long a finished card stays (admin settings). */
  async clientTiming(): Promise<ConnectClientTiming> {
    return (await this.settings.load()).clientTiming;
  }

  async get(userId: string, id: string): Promise<ConnectRequestView> {
    const now = new Date();
    await this.settleConnected(userId, now);
    const row = await this.require(userId, id);
    return this.view(row, await this.entryOf(row), now);
  }

  async decide(
    userId: string,
    id: string,
    body: ConnectDecisionBody,
  ): Promise<{ view: ConnectDecisionView; signIn?: SignInStart | undefined }> {
    const now = new Date();
    await this.settleConnected(userId, now);
    const row = await this.require(userId, id);
    const state = effectiveConnectState(row, now);
    if (state === ConnectRequestState.EXPIRED) {
      await this.requests.markExpired(userId, id, now);
      throw this.expired();
    }
    const entry = await this.entryOf(row);
    if (state !== ConnectRequestState.PENDING) return this.repeat(row, entry, body, now);
    if (body.choice === ConnectChoiceKind.CONNECT) return this.connect(userId, row, entry, now);
    const never = body.choice === ConnectChoiceKind.NEVER_SUGGEST;
    const won = await this.requests.decide({
      id,
      userId,
      now,
      status: ConnectRequestState.DECLINED,
      neverSuggest: never,
    });
    if (!won) return this.lostRace(userId, id, entry, body, now);
    this.logger.log(`decide: request=${id} slug=${row.slug} choice=${body.choice}`);
    const fresh = await this.require(userId, id);
    return {
      view: {
        state: fresh.status,
        nextStep: ConnectNextStep.CONNECTED,
        request: this.view(fresh, entry, now),
      },
    };
  }

  /** chat-service waits here. A bounded poll over the database, so any replica can answer. */
  async wait(userId: string, id: string, waitMs: number): Promise<ConnectRequestView> {
    const deadline = Date.now() + waitMs;
    const { waitPollMs } = await this.settings.load();
    for (;;) {
      const now = new Date();
      await this.settleConnected(userId, now);
      const row = await this.require(userId, id);
      if (
        effectiveConnectState(row, now) !== ConnectRequestState.PENDING ||
        Date.now() >= deadline
      ) {
        return this.view(row, await this.entryOf(row), now);
      }
      const pause = Math.min(waitPollMs, Math.max(deadline - Date.now(), 0));
      await new Promise<void>((resolve) => {
        setTimeout(resolve, pause);
      });
    }
  }

  /**
   * A sign-in can finish anywhere (the card's tab, the plugins page). Any open request of this user whose
   * platform is now connected becomes CONNECTED, so the answer never depends on which path finished it.
   */
  async settleConnected(userId: string, now: Date): Promise<void> {
    const open = await this.requests.listPending(userId, now, CONNECT_LIST_LIMIT);
    if (open.length === 0) return;
    const installs = await this.platforms.installsOf(userId);
    const done = new Map<string, string>();
    for (const row of open) {
      const entry = await this.candidates.entry(row.slug);
      const facts = entry === null ? null : entryFacts(entry);
      const install = installs.find((candidate) => candidate.slug === row.slug);
      if (facts !== null && install !== undefined && isConnected(facts.authKind, install)) {
        done.set(row.slug, install.id);
      }
    }
    if (done.size > 0) await this.requests.markConnectedForSlugs(userId, done, now);
  }

  private async connect(
    userId: string,
    row: ConnectRequestRow,
    entry: PlatformEntryRecord,
    now: Date,
  ): Promise<{ view: ConnectDecisionView; signIn?: SignInStart | undefined }> {
    // The plan is checked again at the moment of installing, not only when the card was raised.
    await this.assertMayInstall(userId, entry);
    const begun = await this.flow.begin(userId, row, entry);
    if (begun.nextStep === ConnectNextStep.CONNECTED) {
      await this.requests.decide({
        id: row.id,
        userId,
        now,
        status: ConnectRequestState.CONNECTED,
        installId: begun.installId,
      });
    } else {
      await this.requests.attachInstall(userId, row.id, begun.installId);
    }
    const fresh = await this.require(userId, row.id);
    return {
      view: {
        state: fresh.status,
        nextStep: begun.nextStep,
        request: this.view(fresh, entry, now),
        installId: begun.installId,
        ...(begun.signIn === undefined ? {} : { authorizeUrl: begun.signIn.authorizeUrl }),
      },
      signIn: begun.signIn,
    };
  }

  private async assertMayInstall(userId: string, entry: PlatformEntryRecord): Promise<void> {
    await this.planGate.resolveInstallCap(userId, entry.allowedPlanSlugs);
  }

  /** The same choice sent again is a clean answer; a different one on a closed request is a 409. */
  private async repeat(
    row: ConnectRequestRow,
    entry: PlatformEntryRecord,
    body: ConnectDecisionBody,
    now: Date,
  ): Promise<{ view: ConnectDecisionView }> {
    const sameChoice =
      (row.status === ConnectRequestState.CONNECTED && body.choice === ConnectChoiceKind.CONNECT) ||
      (row.status === ConnectRequestState.DECLINED &&
        body.choice ===
          (row.neverSuggest ? ConnectChoiceKind.NEVER_SUGGEST : ConnectChoiceKind.NOT_NOW));
    if (!sameChoice) {
      throw new ConflictException({
        message: 'This request was already answered',
        errorCode: ConnectRequestErrorCode.ALREADY_DECIDED,
      });
    }
    return {
      view: {
        state: row.status,
        nextStep: ConnectNextStep.CONNECTED,
        request: this.view(row, entry, now),
        ...(row.installId === null ? {} : { installId: row.installId }),
      },
    };
  }

  private async lostRace(
    userId: string,
    id: string,
    entry: PlatformEntryRecord,
    body: ConnectDecisionBody,
    now: Date,
  ): Promise<{ view: ConnectDecisionView }> {
    const row = await this.require(userId, id);
    if (effectiveConnectState(row, now) === ConnectRequestState.EXPIRED) throw this.expired();
    return this.repeat(row, entry, body, now);
  }

  private view(row: ConnectRequestRow, entry: PlatformEntryRecord, now: Date): ConnectRequestView {
    const facts = entryFacts(entry);
    return toConnectView(
      row,
      {
        name: facts?.name ?? entry.slug,
        authKind: facts?.authKind ?? AuthKind.NONE,
        iconKey: entry.iconKey,
      },
      now,
    );
  }

  private async entryOf(row: ConnectRequestRow): Promise<PlatformEntryRecord> {
    const entry = await this.candidates.entry(row.slug);
    if (entry === null) throw this.unavailable();
    return entry;
  }

  private async require(userId: string, id: string): Promise<ConnectRequestRow> {
    const row = await this.requests.findOwned(userId, id);
    if (row === null) {
      throw new NotFoundException({
        message: 'Connect request not found',
        errorCode: ConnectRequestErrorCode.NOT_FOUND,
      });
    }
    return row;
  }

  private expired(): GoneException {
    return new GoneException({
      message: 'This request ran out of time',
      errorCode: ConnectRequestErrorCode.EXPIRED,
    });
  }

  private unavailable(): NotFoundException {
    return new NotFoundException({
      message: 'This platform is not available',
      errorCode: ConnectRequestErrorCode.PLATFORM_UNAVAILABLE,
    });
  }

  private notSuggested(): ConflictException {
    return new ConflictException({
      message: 'This platform is not suggested here',
      errorCode: ConnectRequestErrorCode.NOT_SUGGESTED,
    });
  }
}
