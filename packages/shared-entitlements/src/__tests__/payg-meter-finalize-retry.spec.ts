import { type Mock, vi } from 'vitest';

import { PaygMeter } from '../payg-meter';
import { type PaygFinalizeStore, type PaygPendingFinalize } from '../payg-finalize-retry.types';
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
const BOOKED = { settled: true, billingMode: 'PAYG', settledCostMicroUsd: 10 };

function reply(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

function meter(extra: Partial<ConstructorParameters<typeof PaygMeter>[0]> = {}): PaygMeter {
  return new PaygMeter({
    authServiceUrl: 'https://auth.test',
    interServiceToken: 'tok',
    finalizeRetryBaseDelayMs: 1_000,
    finalizeRetryMaxDelayMs: 4_000,
    ...extra,
  });
}

function finalizeCalls(stub: Mock): number {
  return stub.mock.calls.filter(([url]) => String(url).endsWith('/finalize')).length;
}

describe('PaygMeter finalize retry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps a settle auth-service did not answer and sends it again until booked', async () => {
    const stub = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(reply(503, null))
      .mockResolvedValue(reply(200, BOOKED));
    vi.stubGlobal('fetch', stub);
    const m = meter();

    await expect(m.finalize(HOLD, USAGE)).resolves.toBeUndefined();
    expect(m.pendingFinalizeCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(finalizeCalls(stub)).toBe(2);
    expect(m.pendingFinalizeCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(finalizeCalls(stub)).toBe(3);
    expect(m.pendingFinalizeCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(finalizeCalls(stub)).toBe(3);
  });

  it('reads the wait from a setting function each time, so an admin edit applies at once', async () => {
    const stub = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', stub);
    let base = 1_000;
    const m = meter({ finalizeRetryBaseDelayMs: () => base, finalizeRetryMaxDelayMs: 100_000 });
    await m.finalize(HOLD, USAGE);
    base = 10_000;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(finalizeCalls(stub)).toBe(2);
    // the second wait is base x 2 with the NEW base
    await vi.advanceTimersByTimeAsync(19_999);
    expect(finalizeCalls(stub)).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(finalizeCalls(stub)).toBe(3);
    m.stopFinalizeRetries();
  });

  it('falls back to the seeded default when a setting reads zero or not a number, never a tight loop', async () => {
    const stub = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', stub);
    const m = meter({
      finalizeRetryBaseDelayMs: () => 0,
      finalizeRetryMaxDelayMs: () => Number.NaN,
    });
    await m.finalize(HOLD, USAGE);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(finalizeCalls(stub)).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(finalizeCalls(stub)).toBe(2);
    m.stopFinalizeRetries();
  });

  it('resumes what the store kept when Nest starts it, and stops the timers when Nest ends it', async () => {
    const stub = vi.fn().mockResolvedValue(reply(200, BOOKED));
    vi.stubGlobal('fetch', stub);
    const kept: PaygPendingFinalize = {
      reservationId: 'res-kept',
      body: { reservationId: 'res-kept' },
      hold: { ...HOLD, reservationId: 'res-kept' },
      attempts: 0,
      firstFailedAt: '2026-12-24T00:00:00.000Z',
    };
    const store: PaygFinalizeStore = {
      save: vi.fn().mockResolvedValue(undefined),
      remove: vi.fn().mockResolvedValue(undefined),
      loadPending: vi.fn().mockResolvedValue([kept]),
    };
    const m = meter({ finalizeStore: store });
    m.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.pendingFinalizeCount()).toBe(1);
    m.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(finalizeCalls(stub)).toBe(0);
  });

  it('sends the same body on every try', async () => {
    const stub = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValue(reply(200, BOOKED));
    vi.stubGlobal('fetch', stub);
    const m = meter();
    await m.finalize(HOLD, USAGE, { videoSeconds: 4 });
    await vi.advanceTimersByTimeAsync(1_000);
    const bodies = stub.mock.calls.map(([, init]) => (init as { body: string }).body);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toBe(bodies[0]);
  });

  it('never waits longer than the longest wait', async () => {
    const stub = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', stub);
    const m = meter();
    await m.finalize(HOLD, USAGE);
    await vi.advanceTimersByTimeAsync(1_000 + 2_000 + 4_000 + 4_000 + 4_000);
    expect(finalizeCalls(stub)).toBe(6);
    expect(m.pendingFinalizeCount()).toBe(1);
    m.stopFinalizeRetries();
  });

  it('treats an answer that says already settled as booked and stops', async () => {
    const stub = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('timeout'))
      .mockResolvedValue(reply(200, { settled: false, billingMode: 'UNKNOWN' }));
    vi.stubGlobal('fetch', stub);
    const m = meter();
    await m.finalize(HOLD, USAGE);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(m.pendingFinalizeCount()).toBe(0);
  });

  it('keeps one entry when the same hold is settled twice while pending', async () => {
    const stub = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', stub);
    const m = meter();
    await m.finalize(HOLD, USAGE);
    await m.finalize(HOLD, USAGE);
    expect(m.pendingFinalizeCount()).toBe(1);
    m.stopFinalizeRetries();
  });

  it('drops a settle auth-service refuses as malformed instead of repeating it forever', async () => {
    const stub = vi.fn().mockResolvedValue(reply(400, { message: 'bad' }));
    vi.stubGlobal('fetch', stub);
    const m = meter();
    await m.finalize(HOLD, USAGE);
    expect(m.pendingFinalizeCount()).toBe(0);
    expect(finalizeCalls(stub)).toBe(1);
  });

  it('keeps a settle that was refused with 401 until the token is fixed', async () => {
    const stub = vi
      .fn()
      .mockResolvedValueOnce(reply(401, null))
      .mockResolvedValue(reply(200, BOOKED));
    vi.stubGlobal('fetch', stub);
    const m = meter();
    await m.finalize(HOLD, USAGE);
    expect(m.pendingFinalizeCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(m.pendingFinalizeCount()).toBe(0);
  });

  it('does not queue anything for an unmetered hold', async () => {
    const stub = vi.fn();
    vi.stubGlobal('fetch', stub);
    const m = meter();
    await m.finalize({ ...HOLD, metered: false, reservationId: null }, USAGE);
    expect(stub).not.toHaveBeenCalled();
    expect(m.pendingFinalizeCount()).toBe(0);
  });

  it('saves a failed settle to the store and removes it once booked', async () => {
    const saved: PaygPendingFinalize[] = [];
    const removed: string[] = [];
    const store: PaygFinalizeStore = {
      save: (entry) => {
        saved.push(entry);
        return Promise.resolve();
      },
      remove: (id) => {
        removed.push(id);
        return Promise.resolve();
      },
      loadPending: () => Promise.resolve([]),
    };
    const stub = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValue(reply(200, BOOKED));
    vi.stubGlobal('fetch', stub);
    const m = meter({ finalizeStore: store });
    await m.finalize(HOLD, USAGE);
    expect(saved.map((entry) => entry.reservationId)).toEqual(['res-1']);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(removed).toEqual(['res-1']);
  });

  it('takes up the settles an earlier run left in the store', async () => {
    const entry: PaygPendingFinalize = {
      reservationId: 'res-old',
      body: { reservationId: 'res-old' },
      hold: { ...HOLD, reservationId: 'res-old' },
      attempts: 0,
      firstFailedAt: '2026-12-24T00:00:00.000Z',
    };
    const store: PaygFinalizeStore = {
      save: () => Promise.resolve(),
      remove: () => Promise.resolve(),
      loadPending: () => Promise.resolve([entry]),
    };
    const stub = vi.fn().mockResolvedValue(reply(200, BOOKED));
    vi.stubGlobal('fetch', stub);
    const m = meter({ finalizeStore: store });
    await expect(m.resumePendingFinalizes()).resolves.toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(finalizeCalls(stub)).toBe(1);
    expect(m.pendingFinalizeCount()).toBe(0);
  });

  it('does not fail the caller when every try fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const m = meter();
    await expect(m.finalize(HOLD, USAGE)).resolves.toBeUndefined();
    m.stopFinalizeRetries();
  });
});
