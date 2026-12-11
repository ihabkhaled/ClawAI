import { randomUUID } from 'node:crypto';
import type { WatchdogEvent } from '../../shared/event-bus';
import { logger } from '../../shared/logger';
import type { DetectorFinding } from '../../watchers/log/types';
import { AccountWatch } from './account-watch';
import { fetchAuthActivity } from './auth-activity.client';
import {
  MongoAuthFeedStore,
  MongoSessionOriginStore,
  type AuthFeedState,
  type AuthFeedStore,
} from './auth-activity.store';
import type { AuthActivityEntry, AuthActivityFetcher } from './auth-activity.types';
import { SessionWatch } from './session-watch';

/** A feed that worked and then stayed unreadable this long is reported as a monitoring gap. */
export const FEED_GAP_AFTER_MS = 15 * 60_000;
const FEED_SOURCE = 'watchdog-auth-activity';

export interface AuthActivityPollerDeps {
  emit: (event: WatchdogEvent) => void;
  fetch?: AuthActivityFetcher;
  store?: AuthFeedStore;
  sessions?: SessionWatch;
  accounts?: AccountWatch;
}

function toEvent(finding: DetectorFinding, at: string): WatchdogEvent {
  return {
    id: randomUUID(),
    domain: 'log',
    severity: finding.severity,
    source: finding.source,
    detectedAt: at,
    summary: finding.summary,
    rawEvidence: { kind: finding.kind, evidence: finding.evidence },
  };
}

export class AuthActivityPoller {
  private readonly emit: (event: WatchdogEvent) => void;
  private readonly fetchPage: AuthActivityFetcher;
  private readonly store: AuthFeedStore;
  private readonly sessions: SessionWatch;
  private readonly accounts: AccountWatch;
  private running = false;

  constructor(deps: AuthActivityPollerDeps) {
    this.emit = deps.emit;
    this.fetchPage = deps.fetch ?? fetchAuthActivity;
    this.store = deps.store ?? new MongoAuthFeedStore();
    this.sessions = deps.sessions ?? new SessionWatch(new MongoSessionOriginStore());
    this.accounts = deps.accounts ?? new AccountWatch();
  }

  async tick(nowMs: number = Date.now()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.read(nowMs);
    } finally {
      this.running = false;
    }
  }

  private async read(nowMs: number): Promise<void> {
    const state = await this.store.readState();
    try {
      const page = await this.fetchPage(state.cursor);
      await this.store.addSignIns(page.entries.filter((entry) => entry.type !== 'session-refresh'));
      for (const entry of page.entries) await this.judge(entry);
      // A head behind our cursor means the feed was emptied and counts from the start again.
      const cursor = page.head < state.cursor ? 0 : (page.entries.at(-1)?.seq ?? state.cursor);
      await this.store.writeState({
        cursor,
        lastSuccessAt: new Date(nowMs),
        lastFailureAt: state.lastFailureAt,
        error: null,
        gapReported: false,
      });
    } catch (error) {
      await this.failed(state, error, nowMs);
    }
  }

  private async judge(entry: AuthActivityEntry): Promise<void> {
    const account = this.accounts.observe(entry);
    if (account) this.emit(toEvent(account, entry.at));
    const session = await this.sessions.observe(entry);
    if (session) this.emit(toEvent(session, entry.at));
  }

  private async failed(state: AuthFeedState, error: unknown, nowMs: number): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    logger.warn({ error: message }, 'sign-in feed could not be read');
    const silentFor = state.lastSuccessAt === null ? 0 : nowMs - state.lastSuccessAt.getTime();
    const report = silentFor > FEED_GAP_AFTER_MS && !state.gapReported;
    if (report) {
      this.emit({
        id: randomUUID(),
        domain: 'log',
        severity: 'suspicious',
        source: FEED_SOURCE,
        detectedAt: new Date(nowMs).toISOString(),
        summary: 'The watchdog can no longer read sign-ins and sessions from auth-service',
        rawEvidence: { kind: 'monitoring-gap', check: 'auth-activity-feed', error: message },
      });
    }
    await this.store.writeState({
      ...state,
      lastFailureAt: new Date(nowMs),
      error: message.slice(0, 200),
      gapReported: state.gapReported || report,
    });
  }
}
