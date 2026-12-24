import { Logger } from '@nestjs/common';
import { vi } from 'vitest';

import { type PaygFinalizeRow, paygFinalizeStoreOver } from '../payg-finalize-row';
import { PaygMeter } from '../payg-meter';
import { type PaygHold } from '../payg-meter.types';

const HOLD: PaygHold = {
  metered: true,
  maxOutputTokens: 100,
  clamped: false,
  reservationId: 'res-1',
  heldMicroUsd: 50_000,
  availableAfterMicroUsd: 1_000_000,
  reason: null,
};
const USAGE = { promptTokens: 1, completionTokens: 2, cachedPromptTokens: 0, reasoningTokens: 0 };

function reply(status: number): Response {
  return { status, ok: status >= 200 && status < 300, json: () => Promise.resolve({}) } as Response;
}

/** The database as the service sees it: rows keyed by reservation id, JSON round-tripped like a text column. */
function memoryRows() {
  const rows = new Map<string, PaygFinalizeRow>();
  const store = paygFinalizeStoreOver({
    upsert: (row) => {
      if (!rows.has(row.reservationId)) {
        rows.set(row.reservationId, {
          ...row,
          body: JSON.parse(JSON.stringify(row.body)),
          hold: JSON.parse(JSON.stringify(row.hold)),
        });
      }
      return Promise.resolve();
    },
    delete: (id) => {
      rows.delete(id);
      return Promise.resolve();
    },
    listOldestFirst: (limit) => Promise.resolve([...rows.values()].slice(0, limit)),
  });
  return { rows, store };
}

function meter(store: ReturnType<typeof memoryRows>['store']): PaygMeter {
  return new PaygMeter({
    authServiceUrl: 'https://auth.test',
    interServiceToken: 'tok',
    finalizeRetryBaseDelayMs: 1_000,
    finalizeRetryMaxDelayMs: 4_000,
    finalizeStore: store,
  });
}

function finalizeBodies(stub: ReturnType<typeof vi.fn>): Record<string, unknown>[] {
  return stub.mock.calls
    .filter(([url]) => String(url).endsWith('/finalize'))
    .map(([, init]) => JSON.parse(String((init as { body: string }).body)));
}

describe('settles kept in a service database', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('survives a restart: a new process reloads the settle and sends the same body', async () => {
    const { rows, store } = memoryRows();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const before = meter(store);
    await before.finalize(HOLD, USAGE, { codeRuns: 2 });
    expect(rows.size).toBe(1);
    before.stopFinalizeRetries();

    const booked = vi.fn().mockResolvedValue(reply(200));
    vi.stubGlobal('fetch', booked);
    const after = meter(store);
    expect(await after.resumePendingFinalizes()).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(finalizeBodies(booked)).toHaveLength(1);
    expect(finalizeBodies(booked)[0]).toMatchObject({ reservationId: 'res-1', codeRuns: 2 });
    expect(rows.size).toBe(0);
    after.stopFinalizeRetries();
  });

  it('two replicas that reload the same row both send it; it leaves the table once and is never lost', async () => {
    const { rows, store } = memoryRows();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const origin = meter(store);
    await origin.finalize(HOLD, USAGE);
    origin.stopFinalizeRetries();

    // auth-service books the first send and answers the replay as already settled (a 200 either way)
    const booked = vi.fn().mockResolvedValue(reply(200));
    vi.stubGlobal('fetch', booked);
    const [one, two] = [meter(store), meter(store)];
    await Promise.all([one.resumePendingFinalizes(), two.resumePendingFinalizes()]);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(finalizeBodies(booked).map((body) => body['reservationId'])).toEqual(['res-1', 'res-1']);
    expect(rows.size).toBe(0);
    one.stopFinalizeRetries();
    two.stopFinalizeRetries();
  });

  it('keeps the row while auth-service is still down, and a second save keeps one row', async () => {
    const { rows, store } = memoryRows();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(503)));
    const m = meter(store);
    await m.finalize(HOLD, USAGE);
    await store.save({
      reservationId: 'res-1',
      body: { reservationId: 'res-1' },
      hold: HOLD,
      attempts: 0,
      firstFailedAt: new Date().toISOString(),
    });
    await vi.advanceTimersByTimeAsync(10_000);

    expect(rows.size).toBe(1);
    m.stopFinalizeRetries();
  });

  it('drops a refused settle from the table instead of sending it forever', async () => {
    const { rows, store } = memoryRows();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const m = meter(store);
    await m.finalize(HOLD, USAGE);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(422)));
    await vi.advanceTimersByTimeAsync(1_000);

    expect(rows.size).toBe(0);
    m.stopFinalizeRetries();
  });

  it('skips a damaged row: a body that names another reservation, a missing hold, a non-object', async () => {
    const { rows, store } = memoryRows();
    const stamp = new Date();
    rows.set('res-a', {
      reservationId: 'res-a',
      body: { reservationId: 'res-OTHER' },
      hold: HOLD,
      attempts: 0,
      firstFailedAt: stamp,
    });
    rows.set('res-b', {
      reservationId: 'res-b',
      body: { reservationId: 'res-b' },
      hold: null,
      attempts: 0,
      firstFailedAt: stamp,
    });
    rows.set('res-c', {
      reservationId: 'res-c',
      body: 'not json object',
      hold: HOLD,
      attempts: 0,
      firstFailedAt: stamp,
    });
    rows.set('res-d', {
      reservationId: 'res-d',
      body: { reservationId: 'res-d' },
      hold: { ...HOLD, reservationId: 'res-d' },
      attempts: -4,
      firstFailedAt: stamp,
    });

    const loaded = await store.loadPending();

    expect(loaded.map((entry) => entry.reservationId)).toEqual(['res-d']);
    expect(loaded[0]?.attempts).toBe(0);
  });

  describe('damaged rows are visible', () => {
    const MARKER = 'STORED-TEXT-MARKER-DO-NOT-LOG';

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('logs one warning per sweep with the count and ids, never the stored text', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { rows, store } = memoryRows();
      const stamp = new Date();
      rows.set('res-a', {
        reservationId: 'res-a',
        body: { reservationId: 'res-OTHER', note: MARKER },
        hold: HOLD,
        attempts: 0,
        firstFailedAt: stamp,
      });
      rows.set('res-b', {
        reservationId: 'res-b',
        body: MARKER,
        hold: MARKER,
        attempts: 0,
        firstFailedAt: stamp,
      });
      rows.set('res-ok', {
        reservationId: 'res-ok',
        body: { reservationId: 'res-ok' },
        hold: { ...HOLD, reservationId: 'res-ok' },
        attempts: 0,
        firstFailedAt: stamp,
      });

      await store.loadPending();
      expect(warn).toHaveBeenCalledTimes(1);
      const message = String(warn.mock.calls[0]?.[0]);
      expect(message).toContain('2 unconfirmed settle row(s)');
      expect(message).toContain('res-a');
      expect(message).toContain('res-b');
      expect(message).not.toContain('res-ok');
      expect(message).not.toContain(MARKER);

      await store.loadPending();
      expect(warn).toHaveBeenCalledTimes(2);
      expect(rows.size).toBe(3);
    });

    it('is silent when no row is damaged and names at most twenty ids', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { rows, store } = memoryRows();
      await store.loadPending();
      expect(warn).not.toHaveBeenCalled();

      for (let index = 0; index < 25; index += 1) {
        rows.set(`bad-${index}`, {
          reservationId: `bad-${index}`,
          body: null,
          hold: null,
          attempts: 0,
          firstFailedAt: new Date(),
        });
      }
      await store.loadPending();
      const message = String(warn.mock.calls[0]?.[0]);
      expect(message).toContain('25 unconfirmed settle row(s)');
      expect(message).toContain('bad-19');
      expect(message).not.toContain('bad-20');
      expect(message).toContain('and 5 more');
    });
  });
});

describe('the periodic sweep of the store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function rowFor(id: string, at: number): PaygFinalizeRow {
    return {
      reservationId: id,
      body: { reservationId: id },
      hold: { ...HOLD, reservationId: id },
      attempts: 0,
      firstFailedAt: new Date(at),
    };
  }

  function sweeper(store: ReturnType<typeof memoryRows>['store'], extra = {}): PaygMeter {
    return new PaygMeter({
      authServiceUrl: 'https://auth.test',
      interServiceToken: 'tok',
      finalizeRetryBaseDelayMs: 1_000,
      finalizeRetryMaxDelayMs: 4_000,
      finalizeReplayIntervalMs: 10_000,
      finalizeReplayBatchSize: 2,
      finalizeStore: store,
      ...extra,
    });
  }

  it('books a settle that overflowed the memory queue with no restart', async () => {
    const { rows, store } = memoryRows();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const m = sweeper(store, { finalizeRetryMaxPending: () => 1 });
    m.onApplicationBootstrap();
    await m.finalize(HOLD, USAGE);
    await m.finalize({ ...HOLD, reservationId: 'res-2' }, USAGE);
    // one waits in memory, the other only in the store
    expect(m.pendingFinalizeCount()).toBe(1);
    expect(rows.size).toBe(2);

    const booked = vi.fn().mockResolvedValue(reply(200));
    vi.stubGlobal('fetch', booked);
    await vi.advanceTimersByTimeAsync(10_000);

    const sent = finalizeBodies(booked).map((body) => body['reservationId']);
    expect(sent).toContain('res-2');
    expect(rows.has('res-2')).toBe(false);
    m.stopFinalizeRetries();
  });

  it('sends at most one batch per sweep, oldest first', async () => {
    const { rows, store } = memoryRows();
    for (const [i, id] of ['a', 'b', 'c', 'd', 'e'].entries()) {
      rows.set(id, rowFor(id, i));
    }
    const booked = vi.fn().mockResolvedValue(reply(200));
    vi.stubGlobal('fetch', booked);

    expect(await sweeper(store).sweepFinalizeStore()).toBe(2);

    expect(finalizeBodies(booked).map((body) => body['reservationId'])).toEqual(['a', 'b']);
    expect([...rows.keys()]).toEqual(['c', 'd', 'e']);
  });

  it('two replicas that sweep the same row both may send it; it is booked once and leaves the table', async () => {
    const { rows, store } = memoryRows();
    rows.set('res-1', rowFor('res-1', 1));
    const booked = vi.fn().mockResolvedValue(reply(200));
    vi.stubGlobal('fetch', booked);
    const [one, two] = [sweeper(store), sweeper(store)];

    await Promise.all([one.sweepFinalizeStore(), two.sweepFinalizeStore()]);

    expect(rows.size).toBe(0);
    // auth books a hold once: every send after the first answers "already settled" (a 200), moving no money
    expect(finalizeBodies(booked).length).toBeGreaterThanOrEqual(1);
  });

  it('does not retry a permanently refused settle: it leaves the table at once', async () => {
    const { rows, store } = memoryRows();
    rows.set('res-1', rowFor('res-1', 1));
    const refused = vi.fn().mockResolvedValue(reply(422));
    vi.stubGlobal('fetch', refused);
    const m = sweeper(store);

    await m.sweepFinalizeStore();
    await m.sweepFinalizeStore();

    expect(rows.size).toBe(0);
    expect(finalizeBodies(refused)).toHaveLength(1);
  });

  it('keeps a row while auth-service is down and tries it again at the next sweep', async () => {
    const { rows, store } = memoryRows();
    rows.set('res-1', rowFor('res-1', 1));
    const down = vi.fn().mockResolvedValue(reply(503));
    vi.stubGlobal('fetch', down);
    const m = sweeper(store);

    await m.sweepFinalizeStore();
    expect(rows.size).toBe(1);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200)));
    await m.sweepFinalizeStore();

    expect(rows.size).toBe(0);
  });

  it('never overlaps itself, and stops with the service', async () => {
    const { rows, store } = memoryRows();
    rows.set('res-1', rowFor('res-1', 1));
    let release: (value: Response) => void = () => undefined;
    const slow = vi.fn().mockReturnValue(new Promise<Response>((resolve) => (release = resolve)));
    vi.stubGlobal('fetch', slow);
    const m = sweeper(store);

    const first = m.sweepFinalizeStore();
    expect(await m.sweepFinalizeStore()).toBe(0);
    release(reply(200));
    expect(await first).toBe(1);

    m.onApplicationBootstrap();
    m.onModuleDestroy();
    rows.set('res-9', rowFor('res-9', 9));
    const quiet = vi.fn().mockResolvedValue(reply(200));
    vi.stubGlobal('fetch', quiet);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(quiet).not.toHaveBeenCalled();
  });

  it('falls back to the seeded numbers when a setting is unusable', async () => {
    const { rows, store } = memoryRows();
    for (let i = 0; i < 60; i += 1) {
      rows.set(`r${String(i)}`, rowFor(`r${String(i)}`, i));
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200)));
    const m = sweeper(store, { finalizeReplayBatchSize: () => Number.NaN });

    expect(await m.sweepFinalizeStore()).toBe(50);
  });
});
