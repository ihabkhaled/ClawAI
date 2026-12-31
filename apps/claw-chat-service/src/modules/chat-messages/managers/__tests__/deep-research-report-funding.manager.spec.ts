import {
  type DeepResearchReportCallAnswer,
  DeepResearchReportCallOutcome,
  DeepResearchReportCallRefusal,
} from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import {
  fakeBookingRedis,
  FakeDeepReportLedger,
} from '../../__tests__/helpers/fake-deep-report-ledger.helper';
import { isLimitRefusal } from '../../utilities/deep-research-limit.utility';
import { DeepResearchReportFundingManager } from '../deep-research-report-funding.manager';

vi.mock('../../utilities/deep-research-sleep.utility', () => ({
  sleep: vi.fn(() => Promise.resolve()),
}));

const job = { jobId: 'job-1', userId: 'u1', timeoutMs: 1000, keepMs: 60_000 };
const call = { provider: 'OPENAI', model: 'm', promptTokens: 1000, maxOutputTokens: 2000 };
const usage = {
  inputTokens: 1000,
  cachedInputTokens: 0,
  cacheWriteInputTokens: 0,
  outputTokens: 500,
};
const answered = { outcome: DeepResearchReportCallOutcome.ANSWERED, usage };
const KEY = 'chat:deep-research:bookings:job-1';

const build = (reserve: number | null = 100_000) => {
  const ledger = new FakeDeepReportLedger(reserve, { m: { input: 1_000_000, output: 5_000_000 } });
  const { redis, store } = fakeBookingRedis();
  return {
    ledger,
    store,
    redis,
    manager: new DeepResearchReportFundingManager(ledger as never, redis as never),
  };
};

describe('a job that pays for its own report', () => {
  it('books what a call really used and keeps nothing to send again', async () => {
    const { ledger, manager, store } = build();
    const granted = await manager.open(job, call);
    expect(ledger.reserve).toBe(100_000 - 11_000);
    await manager.close(job, granted, answered);
    expect(ledger.booked).toBe(3500);
    expect(ledger.reserve).toBe(100_000 - 3500);
    expect(store.size).toBe(0);
  });

  it('asks under a new operation every time', async () => {
    const { ledger, manager } = build();
    await manager.open(job, call);
    await manager.open(job, call);
    expect(new Set(ledger.opened.map(({ operationId }) => operationId)).size).toBe(2);
  });

  it('keeps the cost of a call it could not book, with the hold in place, and books it later (M2-4)', async () => {
    const { ledger, manager, store } = build();
    const granted = await manager.open(job, call);
    ledger.down.close = true;
    await expect(manager.close(job, granted, answered)).resolves.toBeUndefined();
    expect(ledger.states()).toEqual(['HELD']);
    await expect(manager.flush(job)).resolves.toBe(false);
    ledger.down.close = false;
    await expect(manager.flush(job)).resolves.toBe(true);
    expect(ledger.booked).toBe(3500);
    expect(store.size).toBe(0);
  });

  it('has a call on record before it leaves, so a writer that dies loses no hold silently', async () => {
    const { ledger, manager, redis } = build();
    await manager.open(job, call);
    // Another process, the same Redis.
    const next = new DeepResearchReportFundingManager(ledger as never, redis as never);
    await expect(next.flush(job)).resolves.toBe(true);
    expect(ledger.states()).toEqual(['UNKNOWN']);
  });

  it('gets the grant whose first answer was lost, with one hold (L1)', async () => {
    const { ledger, manager } = build();
    ledger.lostAnswers = 1;
    await manager.close(job, await manager.open(job, call), answered);
    expect(ledger.states()).toEqual(['SETTLED']);
    expect(ledger.reserve).toBe(100_000 - 3500);
  });

  it('gives back the hold of a grant that never arrived (L1)', async () => {
    const { ledger, manager, store } = build();
    ledger.lostAnswers = 2;
    await expect(manager.open(job, call)).rejects.toThrow('timed out');
    expect(ledger.states()).toEqual(['RELEASED']);
    expect(ledger.reserve).toBe(100_000);
    expect(store.size).toBe(0);
  });

  it('gives it back later when research-service cannot be reached at all (L1)', async () => {
    const { ledger, manager, redis } = build();
    ledger.lostAnswers = 2;
    ledger.down.close = true;
    await expect(manager.open(job, call)).rejects.toThrow('timed out');
    expect(ledger.states()).toEqual(['HELD']);
    ledger.down.close = false;
    // Another process, the same Redis.
    const next = new DeepResearchReportFundingManager(ledger as never, redis as never);
    await expect(next.flush(job)).resolves.toBe(true);
    expect(ledger.states()).toEqual(['RELEASED']);
  });

  it('gives back a hold when the repeated question is refused, for the first may have been granted (L1)', async () => {
    const { ledger, manager } = build();
    ledger.lostAnswers = 1;
    const open = ledger.open;
    ledger.open = async (jobId, body): Promise<DeepResearchReportCallAnswer> => {
      try {
        return await open(jobId, body);
      } finally {
        ledger.waiting = false;
      }
    };
    await expect(manager.open(job, call)).rejects.toMatchObject({ stopped: true });
    expect(ledger.states()).toEqual(['RELEASED']);
  });

  it('keeps nothing to send again for a call that was plainly refused', async () => {
    const { ledger, manager, store } = build(100);
    await manager.open(job, call).catch(() => null);
    expect(ledger.closed).toEqual([]);
    expect(store.size).toBe(0);
  });

  it('tries a few more times after the report, then stops', async () => {
    const { ledger, manager } = build();
    const granted = await manager.open(job, call);
    ledger.down.close = true;
    const close = vi.spyOn(ledger, 'close');
    await manager.close(job, granted, answered);
    const before = close.mock.calls.length;
    await expect(manager.settleLater(job, { retries: 3, delayMs: 1 })).resolves.toBeUndefined();
    expect(close.mock.calls.length - before).toBe(8);
  });

  it('still books at once without Redis', async () => {
    const { ledger } = build();
    const redis = {
      getClient: () => {
        throw new Error('redis is down');
      },
    };
    const manager = new DeepResearchReportFundingManager(ledger as never, redis as never);
    await manager.close(job, await manager.open(job, call), answered);
    expect(ledger.booked).toBe(3500);
  });

  it('drops an unreadable list instead of failing the report', async () => {
    const { manager, store } = build();
    store.set(KEY, 'not json');
    await expect(manager.flush(job)).resolves.toBe(true);
  });

  it('reads no money left as a limit, and the other refusals as what they are', async () => {
    const { ledger, manager } = build(100);
    const error = await manager.open(job, call).catch((caught: unknown) => caught);
    expect(isLimitRefusal(error)).toBe(true);
    for (const [refusal, stopped] of [
      [DeepResearchReportCallRefusal.NO_PRICE, false],
      [DeepResearchReportCallRefusal.REPEATED, false],
      [DeepResearchReportCallRefusal.NOT_WAITING, true],
    ] as const) {
      ledger.open = () => Promise.resolve({ granted: false, refusal });
      await expect(manager.open(job, call)).rejects.toMatchObject({ stopped });
    }
  });

  it.each([
    ['another job', { jobId: 'job-2' }],
    ['another operation', { operationId: 'other' }],
    ['another model', { model: 'dearer' }],
    ['another provider', { provider: 'GEMINI' }],
    ['a grant that ran out', { expiresAt: '2020-01-01T00:00:00.000Z' }],
    ['a grant without a readable end', { expiresAt: 'soon' }],
  ])('refuses the grant of %s', async (_name, change) => {
    const { ledger, manager } = build();
    const open = ledger.open;
    ledger.open = async (jobId, body): Promise<DeepResearchReportCallAnswer> => {
      const answer = await open(jobId, body);
      return answer.granted ? { granted: true, grant: { ...answer.grant, ...change } } : answer;
    };
    await expect(manager.open(job, call)).rejects.toThrow('grant');
    // Its call is never made, so the money goes back.
    expect(ledger.states()).toEqual(['RELEASED']);
  });

  it('gives the terms under the names chat asked with, and none for a job that no longer waits', async () => {
    const { ledger, manager } = build();
    const models = [
      { provider: 'OPENAI', model: 'm' },
      { provider: 'OPENAI', model: 'unpriced' },
    ];
    await expect(manager.terms(job, models)).resolves.toMatchObject({
      reserveMicroUsd: 100_000,
      models: [{ provider: 'OPENAI', model: 'm' }],
    });
    ledger.waiting = false;
    await expect(manager.terms(job, models)).resolves.toBeNull();
  });
});
