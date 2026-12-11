import { describe, expect, it } from 'vitest';

import type { WatchdogEvent } from '../../shared/event-bus';
import { ACCOUNT_FAILURE_LIMIT, ACCOUNT_WINDOW_MS, AccountWatch } from '../accounts/account-watch';
import { parseAuthActivityPage } from '../accounts/auth-activity.client';
import { AuthActivityPoller, FEED_GAP_AFTER_MS } from '../accounts/auth-activity.poller';
import {
  EMPTY_FEED_STATE,
  type AuthFeedState,
  type AuthFeedStore,
} from '../accounts/auth-activity.store';
import type { AuthActivityEntry, AuthOrigin } from '../accounts/auth-activity.types';
import {
  SessionWatch,
  type SessionChange,
  type SessionOriginStore,
} from '../accounts/session-watch';
import { authEntry, NOW, VISITOR } from './fixtures';

class MemorySessions implements SessionOriginStore {
  readonly origins = new Map<string, AuthOrigin>();
  readonly changes: SessionChange[] = [];

  async load(sessionId: string): Promise<AuthOrigin | null> {
    return this.origins.get(sessionId) ?? null;
  }

  async save(sessionId: string, origin: AuthOrigin): Promise<void> {
    this.origins.set(sessionId, origin);
  }

  async addChange(change: SessionChange): Promise<void> {
    this.changes.push(change);
  }
}

class MemoryFeed implements AuthFeedStore {
  state: AuthFeedState = { ...EMPTY_FEED_STATE };
  readonly signIns: AuthActivityEntry[] = [];

  async readState(): Promise<AuthFeedState> {
    return this.state;
  }

  async writeState(state: AuthFeedState): Promise<void> {
    this.state = state;
  }

  async addSignIns(entries: readonly AuthActivityEntry[]): Promise<void> {
    this.signIns.push(...entries);
  }
}

function fail(watch: AccountWatch, times: number): unknown[] {
  return Array.from({ length: times }, (_, index) =>
    watch.observe(authEntry({ seq: index, ipAddress: `198.51.100.${String(index)}` })),
  ).filter(Boolean);
}

const origin = authEntry();
const refresh = (overrides: Partial<AuthActivityEntry> = {}): AuthActivityEntry =>
  authEntry({ type: 'session-refresh', sessionId: 's1', start: origin, ...overrides });

describe('AccountWatch', () => {
  it('counts failures for one account across addresses and reports once', () => {
    const watch = new AccountWatch();
    expect(fail(watch, ACCOUNT_FAILURE_LIMIT - 1)).toEqual([]);
    expect(fail(watch, 5)).toMatchObject([
      { kind: 'account-sign-in-failures', severity: 'suspicious' },
    ]);
  });

  it('calls a success after many failures a confirmed threat', () => {
    const watch = new AccountWatch();
    fail(watch, ACCOUNT_FAILURE_LIMIT);
    expect(watch.observe(authEntry({ type: 'sign-in-ok' }))).toMatchObject({
      kind: 'account-sign-in-after-failures',
      severity: 'confirmed-threat',
      evidence: { signedInFrom: VISITOR },
    });
  });

  it('says nothing about a success after a few failures, or after old ones', () => {
    const watch = new AccountWatch();
    fail(watch, 3);
    expect(watch.observe(authEntry({ type: 'sign-in-ok' }))).toBeNull();
    fail(watch, ACCOUNT_FAILURE_LIMIT);
    const later = new Date(NOW + ACCOUNT_WINDOW_MS + 1).toISOString();
    expect(watch.observe(authEntry({ type: 'sign-in-ok', at: later }))).toBeNull();
  });
});

describe('SessionWatch', () => {
  const run = async (
    entry: AuthActivityEntry,
  ): Promise<{ finding: unknown; store: MemorySessions }> => {
    const store = new MemorySessions();
    return { finding: await new SessionWatch(store).observe(entry), store };
  };

  it('ignores a refresh from the same place and program', async () => {
    const { finding, store } = await run(refresh());
    expect(finding).toBeNull();
    expect(store.changes).toEqual([]);
  });

  it('ignores a browser update', async () => {
    expect((await run(refresh({ browser: 'Chrome 141' }))).finding).toBeNull();
  });

  it('records a new address without alerting', async () => {
    const { finding, store } = await run(refresh({ ipAddress: '198.51.100.9' }));
    expect(finding).toBeNull();
    expect(store.changes).toMatchObject([{ changes: ['address'], alerted: false }]);
  });

  it('warns about a new country', async () => {
    const { finding } = await run(refresh({ ipAddress: '198.51.100.9', countryCode: 'FR' }));
    expect(finding).toMatchObject({ kind: 'session-changed', severity: 'suspicious' });
  });

  it('calls a new program from a new address a confirmed threat', async () => {
    const { finding } = await run(
      refresh({ ipAddress: '198.51.100.9', browser: 'Firefox 140', os: 'Linux' }),
    );
    expect(finding).toMatchObject({ severity: 'confirmed-threat' });
  });

  it('compares with the last refresh, not the first sign-in', async () => {
    const store = new MemorySessions();
    const watch = new SessionWatch(store);
    await watch.observe(refresh({ countryCode: 'FR' }));
    expect(await watch.observe(refresh({ countryCode: 'FR' }))).toBeNull();
    expect(store.changes).toHaveLength(1);
  });

  it('ignores our own network and plain sign-ins', async () => {
    expect((await run(refresh({ ipAddress: '10.0.0.4', countryCode: 'FR' }))).finding).toBeNull();
    expect((await run(authEntry({ type: 'sign-in-ok' }))).finding).toBeNull();
  });
});

describe('parseAuthActivityPage', () => {
  it('keeps good entries and drops broken ones', () => {
    const page = parseAuthActivityPage({
      head: 3,
      entries: [authEntry(), { type: 'other' }, null, authEntry({ at: 'not a time' })],
    });
    expect(page.entries).toEqual([authEntry()]);
  });

  it('refuses an unknown shape', () => {
    expect(() => parseAuthActivityPage({ message: 'nope' })).toThrow();
  });
});

describe('AuthActivityPoller', () => {
  const build = (
    fetch: ConstructorParameters<typeof AuthActivityPoller>[0]['fetch'],
  ): { poller: AuthActivityPoller; feed: MemoryFeed; events: WatchdogEvent[] } => {
    const feed = new MemoryFeed();
    const events: WatchdogEvent[] = [];
    const poller = new AuthActivityPoller({
      emit: (event) => events.push(event),
      fetch,
      store: feed,
      sessions: new SessionWatch(new MemorySessions()),
    });
    return { poller, feed, events };
  };

  it('stores sign-ins, raises findings and moves its cursor', async () => {
    const entries = [
      ...Array.from({ length: ACCOUNT_FAILURE_LIMIT }, (_, index) => authEntry({ seq: index + 1 })),
      refresh({ seq: 11, countryCode: 'FR' }),
    ];
    const { poller, feed, events } = build(async () => ({ head: 11, entries }));
    await poller.tick(NOW);
    expect(feed.state.cursor).toBe(11);
    expect(feed.signIns).toHaveLength(ACCOUNT_FAILURE_LIMIT);
    expect(events.map((event) => event.rawEvidence)).toMatchObject([
      { kind: 'account-sign-in-failures' },
      { kind: 'session-changed' },
    ]);
  });

  it('starts over when the feed was emptied', async () => {
    const { poller, feed } = build(async () => ({ head: 2, entries: [] }));
    feed.state = { ...EMPTY_FEED_STATE, cursor: 50 };
    await poller.tick(NOW);
    expect(feed.state.cursor).toBe(0);
  });

  it('reports a feed that stopped working once', async () => {
    const { poller, feed, events } = build(async () => {
      throw new Error('refused');
    });
    feed.state = { ...EMPTY_FEED_STATE, lastSuccessAt: new Date(NOW) };
    await poller.tick(NOW + 60_000);
    expect(events).toEqual([]);
    await poller.tick(NOW + FEED_GAP_AFTER_MS + 1);
    await poller.tick(NOW + FEED_GAP_AFTER_MS + 2);
    expect(events.map((event) => event.rawEvidence)).toMatchObject([{ kind: 'monitoring-gap' }]);
    expect(feed.state.error).toBe('refused');
  });
});
