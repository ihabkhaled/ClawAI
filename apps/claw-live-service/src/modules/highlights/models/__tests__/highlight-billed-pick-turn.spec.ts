// ADR-257, the open risk it named: chat checks the daily token window before a billed pick and
// counts the reply only at its charge, so two billed picks of ONE user that overlap pass the same
// last room. The pick manager now takes the user's turn (HIGHLIGHT_PICK_LEASE_PORT) around each dial
// and around the charge of a replayed reply. The real manager, settlement and lease run over a fake
// database, a fake Redis and a fake chat that keeps the window the way chat and auth do.

import { HighlightPauseReason, ModelCostClass } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { highlightBillingHarness } from '../../billing/__tests__/helpers/highlight-billing-harness.helper';
import { highlightCallMaxMicroUsd } from '../../billing/utilities/highlight-call-cost.utility';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type { HighlightPickLeasePort } from '../../contracts/ports/highlight-pick-lease.port';
import type { HighlightPickedModelRequest } from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import {
  HIGHLIGHT_PICK_LEASE_KEY_PREFIX,
  HIGHLIGHT_PICK_LEASE_MAX_WAIT_MS,
  HIGHLIGHT_PICK_LEASE_TTL_MS,
} from '../../tokens/constants/highlight-pick-lease.constants';
import { HighlightPickLeaseService } from '../../tokens/services/highlight-pick-lease.service';
import {
  FakeLeaseRedis,
  passThroughPickLease,
} from '../../tokens/__tests__/support/highlight-pick-lease.fake';
import { HighlightChatGenerateClient } from '../clients/highlight-chat-generate.client';
import {
  HIGHLIGHT_CHAT_GENERATE_TIMEOUT_MS,
  HIGHLIGHT_CHAT_SETTLE_TIMEOUT_MS,
  HIGHLIGHT_SETTLE_RETRY_DELAYS_MS,
} from '../constants/highlight-models.constants';
import { HighlightAbsorbedCostManager } from '../managers/highlight-absorbed-cost.manager';
import { HighlightPickSettlementManager } from '../managers/highlight-pick-settlement.manager';
import { HighlightPickedCallManager } from '../managers/highlight-picked-call.manager';
import type { HighlightPlatformPickManager } from '../managers/highlight-platform-pick.manager';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ CHAT_SERVICE_URL: 'http://chat.test', INTER_SERVICE_AUTH_TOKEN: 'token' }),
  },
}));

const RATE = {
  rates: {
    inputPerMillionMicroUsd: 1_000_000,
    outputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: null,
    costClass: ModelCostClass.STANDARD,
  },
  isPriced: true,
  isFallbackRate: false,
} as unknown as HighlightModelRate;

const SCHEMA = z.object({ score: z.number().int() });
/** Chat refuses a reply below this much room (MIN_USEFUL_OUTPUT_TOKENS). */
const MIN_ROOM = 64;
const TOKENS_PER_REPLY = 600;
/** Room for one reply and not for the second: 620 - 600 leaves 20, below the smallest useful one. */
const DAY_LIMIT = 620;

/** The user's daily window as chat and auth keep it: checked at generate, counted at CHARGE. */
class FakeTokenChat {
  used = 0;
  inFlight = 0;
  maxInFlight = 0;
  readonly generated: string[] = [];
  readonly reservations = new Map<string, number>();
  /** How long the provider takes, in real milliseconds: this is the window the race lives in. */
  providerMs = 20;

  fetch = async (url: string, init: { body: string; signal?: AbortSignal }): Promise<Response> => {
    // What fetch does with a signal that is already aborted: nothing is sent.
    if (init.signal?.aborted === true) throw new DOMException('aborted', 'AbortError');
    const body = JSON.parse(init.body) as Record<string, unknown>;
    return new URL(url).pathname.endsWith('/settle') ? this.settle(body) : this.generate(body);
  };

  private async generate(body: Record<string, unknown>): Promise<Response> {
    const requestId = body['requestId'] as string;
    this.generated.push(requestId);
    if (DAY_LIMIT - this.used < MIN_ROOM) {
      return Response.json(
        { statusCode: 429, message: 'day used', code: 'QUOTA_DAILY_EXCEEDED' },
        { status: 429 },
      );
    }
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    await new Promise((resolve) => setTimeout(resolve, this.providerMs));
    this.inFlight -= 1;
    const reservationId = `res:${requestId}`;
    this.reservations.set(reservationId, TOKENS_PER_REPLY);
    return Response.json({
      content: '{"score": 7}',
      inputTokens: TOKENS_PER_REPLY - 100,
      outputTokens: 100,
      clamped: false,
      settlement: {
        reservationId,
        usage: {
          promptTokens: TOKENS_PER_REPLY - 100,
          completionTokens: 100,
          cachedPromptTokens: 0,
          reasoningTokens: 0,
        },
        toolCalls: 0,
      },
    });
  }

  private settle(body: Record<string, unknown>): Response {
    const ticket = body['settlement'] as { reservationId: string };
    const tokens = this.reservations.get(ticket.reservationId);
    if (tokens === undefined) return Response.json({ settled: false });
    this.reservations.delete(ticket.reservationId);
    if (body['verdict'] === 'CHARGE') this.used += tokens;
    return Response.json({ settled: true, costMicroUsd: 42 });
  }
}

let harness: ReturnType<typeof highlightBillingHarness>;
let chat: FakeTokenChat;
let redis: FakeLeaseRedis;
/** Runs just before a dial is priced and reserved: where a cancel can land. */
let beforeDial: () => void;

const request = (
  jobId: string,
  userId = 'user1',
  signal: AbortSignal = new AbortController().signal,
): HighlightPickedModelRequest<{ score: number }> =>
  ({
    requestId: `hlm:${jobId}:model:0:batch:0:0`,
    jobId,
    userId,
    stage: 'JUDGE',
    prompt: { system: 'judge', user: 'candidates' },
    images: [],
    schema: SCHEMA,
    maxOutputTokens: 1000,
    signal,
    position: 0,
    provider: 'GEMINI',
    model: 'gemini-x',
  }) as HighlightPickedModelRequest<{ score: number }>;

function build(lease: HighlightPickLeasePort): HighlightPickedCallManager {
  const calls = new HighlightModelCallRepository(harness.db.asPrisma());
  const client = new HighlightChatGenerateClient();
  const absorbed = new HighlightAbsorbedCostManager(
    calls,
    new HighlightPlatformBudgetService(
      new HighlightPlatformBudgetRepository(harness.db.asPrisma()),
      {
        active: async () => ({ version: 1, config: { platformDailyBudgetMicroUsd: 20_000_000 } }),
      } as never,
    ),
  );
  return new HighlightPickedCallManager(
    calls,
    client,
    {} as HighlightPlatformPickManager,
    absorbed,
    new HighlightPickSettlementManager(calls, client, absorbed, harness.billing),
    harness.billing,
    {
      rateFor: async () => RATE,
      maxCallMicroUsd: (...args: Parameters<typeof highlightCallMaxMicroUsd>) => {
        beforeDial();
        return highlightCallMaxMicroUsd(...args);
      },
    },
    lease,
  );
}

const realLease = (): HighlightPickLeaseService => new HighlightPickLeaseService(redis as never);

beforeEach(() => {
  harness = highlightBillingHarness();
  for (const id of ['job1', 'job2', 'job3']) {
    harness.db.addJob({ id, planSlug: 'pro', approvedMaxMicroUsd: 10_000_000n });
  }
  harness.db.addJob({ id: 'jobB', userId: 'user2', planSlug: 'pro' });
  chat = new FakeTokenChat();
  redis = new FakeLeaseRedis();
  beforeDial = vi.fn();
  vi.stubGlobal('fetch', chat.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('two billed picks of one user with room for only one', () => {
  it('control: without the turn both pass the same room and the window is overrun', async () => {
    const manager = build(passThroughPickLease);

    const results = await Promise.all([
      manager.invoke(request('job1')),
      manager.invoke(request('job2')),
    ]);

    expect(results.map((result) => result.kind)).toEqual([
      HighlightModelResultKind.OK,
      HighlightModelResultKind.OK,
    ]);
    expect(chat.used).toBe(2 * TOKENS_PER_REPLY);
    expect(chat.used).toBeGreaterThan(DAY_LIMIT);
    expect(chat.maxInFlight).toBe(2);
  });

  it('with the turn one is answered and the other pauses on TOKENS; the window holds', async () => {
    const manager = build(realLease());

    const results = await Promise.all([
      manager.invoke(request('job1')),
      manager.invoke(request('job2')),
    ]);

    const kinds = results.map((result) => result.kind).sort();
    expect(kinds).toEqual([HighlightModelResultKind.OK, HighlightModelResultKind.PAUSED].sort());
    expect(results.find((result) => result.kind === HighlightModelResultKind.PAUSED)).toEqual({
      kind: HighlightModelResultKind.PAUSED,
      reason: HighlightPauseReason.TOKENS,
    });
    expect(chat.used).toBe(TOKENS_PER_REPLY);
    expect(chat.used).toBeLessThanOrEqual(DAY_LIMIT);
    expect(chat.maxInFlight).toBe(1);
    // The turn is given back at the end of each pick.
    expect(redis.keys.size).toBe(0);
  });

  it('three picks run one after the other, never together', async () => {
    const manager = build(realLease());
    chat.providerMs = 5;

    await Promise.all(['job1', 'job2', 'job3'].map((id) => manager.invoke(request(id))));

    expect(chat.maxInFlight).toBe(1);
  });

  it('another user is not made to wait for the first', async () => {
    const manager = build(realLease());

    await Promise.all([manager.invoke(request('job1')), manager.invoke(request('jobB', 'user2'))]);

    expect(chat.maxInFlight).toBe(2);
    expect(redis.keys.size).toBe(0);
  });
});

describe('a repeat of an answered request id never dials a second time', () => {
  it('a repeat that waited for the turn finds the stored reply and calls nothing', async () => {
    const manager = build(realLease());

    const results = await Promise.all([
      manager.invoke(request('job1')),
      manager.invoke(request('job1')),
    ]);

    expect(chat.generated).toHaveLength(1);
    expect(results).toEqual([
      expect.objectContaining({ kind: HighlightModelResultKind.OK, replayed: false }),
      expect.objectContaining({ kind: HighlightModelResultKind.OK, replayed: true }),
    ]);
    expect(chat.used).toBe(TOKENS_PER_REPLY);
    expect(harness.db.reservations.rows.every((row) => row['settledAt'] !== null)).toBe(true);
    expect(harness.db.providerCosts.rows).toHaveLength(0);
    expect(harness.db.modelCalls.rows).toHaveLength(1);
  });
});

describe('a job stopped before the dial costs nobody anything', () => {
  it('a cancel that lands before the call leaves no cost row, no open reservation, no turn', async () => {
    const manager = build(realLease());
    const abort = new AbortController();
    beforeDial = () => abort.abort();

    const result = await manager.invoke(request('job1', 'user1', abort.signal));

    expect(result.kind).toBe(HighlightModelResultKind.TRANSIENT);
    expect(chat.generated).toHaveLength(0);
    // Nothing was sent, so nothing was billed: no phantom cost row against the day or the user.
    expect(harness.db.providerCosts.rows).toHaveLength(0);
    expect(harness.db.reservations.rows.every((row) => row['settledAt'] !== null)).toBe(true);
    expect(redis.keys.size).toBe(0);
  });
});

describe('the turn is given back on every road out', () => {
  it('a refused call gives it back, so the next pick is not stuck', async () => {
    const manager = build(realLease());
    chat.used = DAY_LIMIT;

    await expect(manager.invoke(request('job1'))).resolves.toMatchObject({
      kind: HighlightModelResultKind.PAUSED,
    });

    expect(redis.keys.size).toBe(0);
  });

  it('a throw inside the pick (its reply cannot be stored) gives it back', async () => {
    const manager = build(realLease());
    const failing = vi
      .spyOn(HighlightModelCallRepository.prototype, 'record')
      .mockRejectedValueOnce(new Error('database down'));

    await expect(manager.invoke(request('job1'))).rejects.toThrow('database down');
    failing.mockRestore();

    expect(redis.keys.size).toBe(0);
  });

  it('a replay of an answered pick takes no turn and calls nothing', async () => {
    const manager = build(realLease());
    await manager.invoke(request('job1'));
    const sets = vi.spyOn(redis, 'set');

    const again = await manager.invoke(request('job1'));

    expect(again).toMatchObject({ kind: HighlightModelResultKind.OK, replayed: true });
    expect(sets).not.toHaveBeenCalled();
    expect(chat.generated).toHaveLength(1);
  });
});

describe('a turn that cannot be had is retried, never a free pass', () => {
  it('Redis down: the pick is a transient failure and chat is not called', async () => {
    const manager = build(realLease());
    redis.failNext = true;

    const result = await manager.invoke(request('job1'));

    expect(result.kind).toBe(HighlightModelResultKind.TRANSIENT);
    expect(chat.generated).toHaveLength(0);
  });

  it('an aborted pick leaves the queue at once', async () => {
    const manager = build(realLease());
    const abort = new AbortController();
    redis.keys.set(`${HIGHLIGHT_PICK_LEASE_KEY_PREFIX}user1`, {
      owner: 'someone-else',
      expiresAt: Number.MAX_SAFE_INTEGER,
    });
    const waiting = manager.invoke(request('job1', 'user1', abort.signal));

    abort.abort();

    await expect(waiting).resolves.toMatchObject({ kind: HighlightModelResultKind.TRANSIENT });
    expect(chat.generated).toHaveLength(0);
  });

  it('a turn that never comes ends after the call timeout, and chat is not called', async () => {
    vi.useFakeTimers();
    const manager = build(realLease());
    redis.keys.set(`${HIGHLIGHT_PICK_LEASE_KEY_PREFIX}user1`, {
      owner: 'someone-else',
      expiresAt: Number.MAX_SAFE_INTEGER,
    });

    const waiting = manager.invoke(request('job1'));
    await vi.advanceTimersByTimeAsync(HIGHLIGHT_PICK_LEASE_MAX_WAIT_MS + 1_000);

    await expect(waiting).resolves.toMatchObject({ kind: HighlightModelResultKind.TRANSIENT });
    expect(chat.generated).toHaveLength(0);
  });
});

describe('the bounds', () => {
  it('a holder that died blocks the user for no longer than the TTL', async () => {
    const lease = realLease();
    const first = await lease.acquire('user1', new AbortController().signal);
    expect(first).not.toBeNull();
    redis.now = HIGHLIGHT_PICK_LEASE_TTL_MS + 1;

    const second = await lease.acquire('user1', new AbortController().signal);

    expect(second).not.toBeNull();
  });

  it('a late release of an expired turn does not free the next holder', async () => {
    const lease = realLease();
    const first = await lease.acquire('user1', new AbortController().signal);
    redis.now = HIGHLIGHT_PICK_LEASE_TTL_MS + 1;
    const second = await lease.acquire('user1', new AbortController().signal);

    await first?.();

    expect(redis.keys.get(`${HIGHLIGHT_PICK_LEASE_KEY_PREFIX}user1`)).toBeDefined();
    await second?.();
    expect(redis.keys.size).toBe(0);
  });

  it('the turn outlives the longest call and its settle tries, and the wait is the call timeout', () => {
    const settleBudget =
      HIGHLIGHT_SETTLE_RETRY_DELAYS_MS.length * HIGHLIGHT_CHAT_SETTLE_TIMEOUT_MS +
      HIGHLIGHT_SETTLE_RETRY_DELAYS_MS.reduce((total, ms) => total + ms, 0) +
      HIGHLIGHT_CHAT_SETTLE_TIMEOUT_MS;
    expect(HIGHLIGHT_PICK_LEASE_TTL_MS).toBeGreaterThanOrEqual(
      HIGHLIGHT_CHAT_GENERATE_TIMEOUT_MS + settleBudget,
    );
    expect(HIGHLIGHT_PICK_LEASE_MAX_WAIT_MS).toBeLessThanOrEqual(
      HIGHLIGHT_CHAT_GENERATE_TIMEOUT_MS,
    );
  });
});
