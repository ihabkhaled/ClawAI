import { Logger } from '@nestjs/common';
import { DeepResearchSettlement } from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { DEFAULT_DEEP_ADMISSION_LIMITS } from '../utilities/deep-admission-limits.utility';
import { owesNothing, settlementOf } from '../utilities/deep-job-settlement.utility';
import { FakeAllowance, makeAdmission } from './deep-admission-harness';
import { makeHarness, makeJob } from './deep-research-harness';

const { CONSUME, RELEASE } = DeepResearchSettlement;

describe('what an ended job does to the count and the price', () => {
  it.each([
    [ResearchJobStatus.COMPLETED, 12, 30, 20, 'a report', CONSUME],
    [ResearchJobStatus.COMPLETED_PARTIAL, 3, 30, 20, 'a partial report', CONSUME],
    [ResearchJobStatus.COMPLETED, 12, 30, 20, null, RELEASE],
    [ResearchJobStatus.COMPLETED_PARTIAL, 3, 30, 20, null, RELEASE],
    [ResearchJobStatus.COMPLETED_PARTIAL, 3, 30, 20, '', RELEASE],
    [ResearchJobStatus.COMPLETED, 0, 30, 20, null, RELEASE],
    [ResearchJobStatus.FAILED, 0, 0, 0, null, RELEASE],
    [ResearchJobStatus.FAILED, 40, 30, 20, 'a report', RELEASE],
    [ResearchJobStatus.CANCELLED, 0, 0, 0, null, RELEASE],
    [ResearchJobStatus.CANCELLED, 2, 1, 1, null, CONSUME],
    [ResearchJobStatus.CANCELLED, 0, 3, 0, null, RELEASE],
    [ResearchJobStatus.CANCELLED, 2, 3, 0, null, CONSUME],
    [ResearchJobStatus.QUEUED, 0, 0, 0, null, null],
    [ResearchJobStatus.RUNNING, 5, 5, 5, null, null],
    [ResearchJobStatus.WRITING, 40, 30, 20, null, null],
  ])(
    '%s with %i sources, %i searches charged, %i answered and %s settles %s',
    (status, sourcesFound, queriesUsed, searchCalls, reportMarkdown, expected) => {
      expect(
        settlementOf({
          status,
          sourcesFound,
          queriesUsed,
          searchCalls,
          reportMarkdown,
          searchesAnswered: 5,
          failedQueries: 0,
        }),
      ).toBe(expected);
    },
  );

  it('gives the count and the dollar back when every search failed, report or not (fin-live-jobs job 10)', () => {
    const base = {
      status: ResearchJobStatus.COMPLETED_PARTIAL,
      sourcesFound: 15,
      queriesUsed: 5,
      searchCalls: 0,
      reportMarkdown: 'a report from free sources',
    };
    expect(settlementOf({ ...base, searchesAnswered: 0, failedQueries: 10 })).toBe(RELEASE);
    expect(settlementOf({ ...base, searchesAnswered: 1, failedQueries: 9 })).toBe(CONSUME);
    // Nothing was sent at all (every answer came from the cache): not a failed search.
    expect(settlementOf({ ...base, searchesAnswered: 0, failedQueries: 0 })).toBe(CONSUME);
  });

  it('owes nothing for an administrator or a row from before the hold existed', () => {
    expect(owesNothing({ billing: ResearchJobBilling.EXEMPT, requestKey: 'k' })).toBe(true);
    expect(owesNothing({ billing: ResearchJobBilling.INCLUDED, requestKey: null })).toBe(true);
    expect(owesNothing({ billing: ResearchJobBilling.PAID, requestKey: 'k' })).toBe(false);
  });
});

describe('the one settlement function', () => {
  let t: ReturnType<typeof makeAdmission>;

  const ended = (overrides: Parameters<typeof makeJob>[0] = {}) =>
    t.store.addFinished({
      userId: 'user-1',
      requestKey: 'chat:m1',
      billing: ResearchJobBilling.INCLUDED,
      status: ResearchJobStatus.COMPLETED,
      sourcesFound: 10,
      queriesUsed: 20,
      searchCalls: 20,
      reportMarkdown: 'the report',
      ...overrides,
    });

  beforeEach(() => {
    t = makeAdmission();
  });

  it('consumes a delivered result once, however often it is called', async () => {
    const job = ended();

    await expect(t.settlement.settle(job.id)).resolves.toBe(true);
    await t.settlement.settle(job.id);
    await t.settlement.settle(job.id);

    expect(t.allowance.settleCalls).toHaveLength(1);
    expect(t.allowance.settlements.get('user-1:chat:m1')).toBe(CONSUME);
    expect(t.store.rows.get(job.id)?.settledAt).not.toBeNull();
  });

  it('tells auth-service what a delivered job cost, so a bought budget gets the rest back (ADR-311)', async () => {
    const job = ended({ billing: ResearchJobBilling.PAID, costMicroUsd: 1_234_567n });

    await t.settlement.settle(job.id);

    expect(t.allowance.settleCalls[0]).toEqual({
      userId: 'user-1',
      requestId: 'chat:m1',
      settlement: CONSUME,
      spentMicroUsd: 1_234_567,
    });
  });

  it('sends no spend with a RELEASE: a job that delivered nothing gets everything back', async () => {
    const job = ended({
      billing: ResearchJobBilling.PAID,
      status: ResearchJobStatus.FAILED,
      costMicroUsd: 1_234_567n,
    });

    await t.settlement.settle(job.id);

    expect(t.allowance.settleCalls[0]).toEqual({
      userId: 'user-1',
      requestId: 'chat:m1',
      settlement: RELEASE,
    });
  });

  it('releases a failed job and a job that found nothing', async () => {
    const failed = ended({
      requestKey: 'chat:f',
      status: ResearchJobStatus.FAILED,
      sourcesFound: 0,
    });
    const empty = ended({ requestKey: 'chat:e', sourcesFound: 0, reportMarkdown: null });

    await t.settlement.settle(failed.id);
    await t.settlement.settle(empty.id);

    expect(t.allowance.settlements.get('user-1:chat:f')).toBe(RELEASE);
    expect(t.allowance.settlements.get('user-1:chat:e')).toBe(RELEASE);
  });

  it('releases a cancel before the first search and consumes one after it', async () => {
    const before = ended({
      requestKey: 'chat:b',
      status: ResearchJobStatus.CANCELLED,
      queriesUsed: 0,
      sourcesFound: 0,
    });
    const after = ended({
      requestKey: 'chat:a',
      status: ResearchJobStatus.CANCELLED,
      queriesUsed: 1,
      sourcesFound: 0,
    });

    await t.settlement.settle(before.id);
    await t.settlement.settle(after.id);

    expect(t.allowance.settlements.get('user-1:chat:b')).toBe(RELEASE);
    expect(t.allowance.settlements.get('user-1:chat:a')).toBe(CONSUME);
  });

  it('never settles a job that has not ended', async () => {
    for (const status of [
      ResearchJobStatus.QUEUED,
      ResearchJobStatus.RUNNING,
      ResearchJobStatus.WRITING,
    ]) {
      const job = ended({ requestKey: `chat:${status}`, status });
      await expect(t.settlement.settle(job.id)).resolves.toBe(false);
    }
    expect(t.allowance.settle).not.toHaveBeenCalled();
  });

  it('asks nobody about an administrator or an old row, and marks them settled', async () => {
    const admin = ended({ requestKey: 'chat:x', billing: ResearchJobBilling.EXEMPT });
    const old = ended({ requestKey: null });

    await expect(t.settlement.settle(admin.id)).resolves.toBe(true);
    await expect(t.settlement.settle(old.id)).resolves.toBe(true);

    expect(t.allowance.settle).not.toHaveBeenCalled();
    expect(t.store.rows.get(admin.id)?.settledAt).not.toBeNull();
    expect(t.store.rows.get(old.id)?.settledAt).not.toBeNull();
    expect(t.events.audit).not.toHaveBeenCalled();
  });

  it('treats a RELEASE of a request auth-service never held as done', async () => {
    const job = ended({ status: ResearchJobStatus.FAILED, sourcesFound: 0, queriesUsed: 0 });

    await expect(t.settlement.settle(job.id)).resolves.toBe(true);

    expect(t.allowance.settleCalls).toHaveLength(1);
    expect(t.store.rows.get(job.id)?.settledAt).not.toBeNull();
  });

  it('keeps a RELEASE that was too early (409) owed: it is sent again, never dropped', async () => {
    const job = ended({ status: ResearchJobStatus.FAILED, sourcesFound: 0, queriesUsed: 0 });
    t.allowance.failSettle = 1;

    await expect(t.settlement.settle(job.id)).resolves.toBe(false);
    expect(t.store.rows.get(job.id)?.settledAt).toBeNull();
    await expect(t.loop.runOnce()).resolves.toMatchObject({ settled: 1 });

    expect(t.store.rows.get(job.id)?.settledAt).not.toBeNull();
    expect(t.allowance.settlements.get('user-1:chat:m1')).toBe(RELEASE);
  });

  it('alerts and stops on a CONSUME of an unknown request: no loop, no charge line', async () => {
    const alert = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const job = ended();
    t.allowance.unknownOnConsume = true;

    await expect(t.settlement.settle(job.id)).resolves.toBe(true);
    await t.loop.runOnce();
    await t.loop.runOnce();

    expect(t.store.rows.get(job.id)?.settledAt).not.toBeNull();
    expect(t.allowance.settleCalls).toHaveLength(1);
    expect(t.events.audit).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('ALERT unknown request'));
    alert.mockRestore();
  });

  it('goes past one job auth-service refuses for good, so it never blocks the refunds of later users', async () => {
    const alert = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const bad = ended({ requestKey: 'chat:bad', userId: 'user-1', finishedAt: new Date(1_000) });
    const later = ended({
      requestKey: 'chat:b',
      userId: 'user-2',
      status: ResearchJobStatus.FAILED,
      finishedAt: new Date(2_000),
    });
    const last = ended({
      requestKey: 'chat:c',
      userId: 'user-3',
      status: ResearchJobStatus.FAILED,
      finishedAt: new Date(3_000),
    });
    t.allowance.refuseFor.add('chat:bad');

    await expect(t.loop.runOnce()).resolves.toMatchObject({ settled: 2 });

    expect(t.store.rows.get(bad.id)?.settledAt).toBeNull();
    expect(t.store.rows.get(later.id)?.settledAt).not.toBeNull();
    expect(t.store.rows.get(last.id)?.settledAt).not.toBeNull();
    expect(t.allowance.settlements.get('user-2:chat:b')).toBe(RELEASE);
    expect(t.allowance.settlements.get('user-3:chat:c')).toBe(RELEASE);
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('keeps failing'));
    alert.mockRestore();
  });

  it('moves a failing job behind the others, so the oldest bad ones cannot fill the whole batch', async () => {
    const alert = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const small = new DeepJobSettlementService(
      t.store as never,
      t.allowance as never,
      t.events as never,
      { current: () => ({ ...DEFAULT_DEEP_ADMISSION_LIMITS, settlementBatch: 2 }) } as never,
    );
    ended({ requestKey: 'chat:bad1', finishedAt: new Date(1_000) });
    ended({ requestKey: 'chat:bad2', finishedAt: new Date(2_000) });
    const good = ended({
      requestKey: 'chat:good',
      status: ResearchJobStatus.FAILED,
      finishedAt: new Date(3_000),
    });
    t.allowance.refuseFor.add('chat:bad1');
    t.allowance.refuseFor.add('chat:bad2');

    await expect(small.retryOwed()).resolves.toBe(0);
    await expect(small.retryOwed()).resolves.toBe(1);

    expect(t.store.rows.get(good.id)?.settledAt).not.toBeNull();
    alert.mockRestore();
  });

  it('stops the round only on an outage, keeping every job owed', async () => {
    const first = ended({ requestKey: 'chat:o1', finishedAt: new Date(1_000) });
    const second = ended({ requestKey: 'chat:o2', finishedAt: new Date(2_000) });
    t.allowance.failSettle = 5;

    await expect(t.loop.runOnce()).resolves.toMatchObject({ settled: 0 });

    expect(t.allowance.settleCalls).toHaveLength(1);
    expect(t.store.rows.get(first.id)?.settledAt).toBeNull();
    expect(t.store.rows.get(second.id)?.settledAt).toBeNull();
  });

  it('publishes how long the oldest unsettled job has waited', async () => {
    ended({ requestKey: 'chat:g1', finishedAt: new Date(Date.now() - 120_000) });
    t.allowance.failSettle = 5;

    await t.loop.runOnce();

    expect(t.loop.oldestOwedSeconds()).toBeGreaterThanOrEqual(120);
    t.allowance.failSettle = 0;
    await t.loop.runOnce();
    expect(t.loop.oldestOwedSeconds()).toBe(0);
  });

  it('keeps an outage from losing the settlement: the job stays owed and the next round sends it', async () => {
    const job = ended();
    t.allowance.failSettle = 2;

    await expect(t.settlement.settle(job.id)).resolves.toBe(false);
    expect(t.store.rows.get(job.id)?.settledAt).toBeNull();
    await expect(t.loop.runOnce()).resolves.toMatchObject({ settled: 0 });
    expect(t.store.rows.get(job.id)?.settledAt).toBeNull();

    await expect(t.loop.runOnce()).resolves.toMatchObject({ settled: 1 });

    expect(t.store.rows.get(job.id)?.settledAt).not.toBeNull();
    expect(t.allowance.settlements.get('user-1:chat:m1')).toBe(CONSUME);
    await t.loop.runOnce();
    expect(t.allowance.settleCalls).toHaveLength(3);
  });

  it('keeps a crash after auth-service answered from doubling money: the retry repeats the same call', async () => {
    const job = ended();
    const mark = vi.spyOn(t.store, 'markSettled').mockRejectedValueOnce(new Error('process died'));

    await expect(t.settlement.settle(job.id)).rejects.toThrow('process died');
    expect(t.store.rows.get(job.id)?.settledAt).toBeNull();
    mark.mockRestore();
    await t.loop.runOnce();

    expect(t.allowance.settleCalls).toHaveLength(2);
    expect(
      new Set(t.allowance.settleCalls.map((call) => `${call.requestId}:${call.settlement}`)).size,
    ).toBe(1);
    expect(t.allowance.settlements.size).toBe(1);
    expect(t.store.rows.get(job.id)?.settledAt).not.toBeNull();
  });

  it('writes the audit line once: a charge for a consume, a refund for a release', async () => {
    const charged = ended();
    const refunded = ended({
      requestKey: 'chat:r',
      status: ResearchJobStatus.FAILED,
      sourcesFound: 0,
    });

    await t.settlement.settle(charged.id);
    await t.settlement.settle(charged.id);
    await t.settlement.settle(refunded.id);

    expect(t.events.audit.mock.calls.map((call) => call[1])).toEqual(['charge', 'refund']);
  });

  it('settles the oldest owed jobs first and no more than one round holds', async () => {
    for (let index = 0; index < 30; index += 1) {
      ended({ requestKey: `chat:b${String(index)}` });
    }
    await expect(t.settlement.retryOwed()).resolves.toBe(25);
    await expect(t.settlement.retryOwed()).resolves.toBe(5);
  });
});

describe('every end path settles through the same function', () => {
  let harness: ReturnType<typeof makeHarness>;
  let allowance: FakeAllowance;
  const key = 'chat:m1';
  const request = { userId: 'user-1', requestId: key };

  beforeEach(() => {
    allowance = new FakeAllowance();
    harness = makeHarness({ allowance });
  });

  const job = (overrides: Parameters<typeof makeJob>[0] = {}) =>
    harness.store.add(
      makeJob({
        requestKey: key,
        billing: ResearchJobBilling.INCLUDED,
        maxQueries: 12,
        maxPages: 6,
        ...overrides,
      }),
    );

  it('releases a job that ended with sources but wrote no report, and announces it', async () => {
    job();

    await harness.worker.processNext();

    expect(harness.store.job().status).toBe(ResearchJobStatus.COMPLETED);
    expect(allowance.settle).toHaveBeenCalledWith({ ...request, settlement: RELEASE });
    expect(harness.events.audit).toHaveBeenCalledWith(expect.anything(), 'refund');
    expect(harness.events.finished).toHaveBeenCalledOnce();
  });

  it('consumes a job that delivered a report, and announces it after the row is saved', async () => {
    job({ reportMarkdown: 'the report' });

    await harness.worker.processNext();

    expect(harness.store.job().status).toBe(ResearchJobStatus.COMPLETED);
    expect(allowance.settle).toHaveBeenCalledWith({
      ...request,
      settlement: CONSUME,
      spentMicroUsd: expect.any(Number),
    });
    expect(harness.store.job().settledAt).not.toBeNull();
    expect(harness.events.finished).toHaveBeenCalledOnce();
    expect(harness.events.finished.mock.calls[0]?.[0]).toMatchObject({
      status: ResearchJobStatus.COMPLETED,
    });
    expect(harness.events.audit).toHaveBeenCalledWith(expect.anything(), 'charge');
  });

  it('releases a job cancelled before its first search', async () => {
    job({ cancelRequested: true });

    await harness.worker.processNext();

    expect(harness.store.job().status).toBe(ResearchJobStatus.CANCELLED);
    expect(harness.executeExpansion).not.toHaveBeenCalled();
    expect(allowance.settle).toHaveBeenCalledWith({ ...request, settlement: RELEASE });
    expect(harness.events.audit).toHaveBeenCalledWith(expect.anything(), 'refund');
  });

  it('consumes a job cancelled after its first search', async () => {
    job({ cancelRequested: true, queriesUsed: 4, sourcesFound: 3 });

    await harness.worker.processNext();

    expect(harness.store.job().status).toBe(ResearchJobStatus.CANCELLED);
    expect(allowance.settle).toHaveBeenCalledWith({
      ...request,
      settlement: CONSUME,
      spentMicroUsd: expect.any(Number),
    });
  });

  it('releases a job that failed', async () => {
    job({ resumeCount: 99 });

    await harness.worker.processNext();

    expect(harness.store.job().status).toBe(ResearchJobStatus.FAILED);
    expect(harness.store.job().stopReason).toBe(DeepJobStopReason.TOO_MANY_RESTARTS);
    expect(allowance.settle).toHaveBeenCalledWith({ ...request, settlement: RELEASE });
  });

  it('releases a job that found nothing', async () => {
    harness.executeExpansion.mockResolvedValue({ providers: [], results: [] });
    job();

    await harness.worker.processNext();

    expect(harness.store.job().sourcesFound).toBe(0);
    expect(allowance.settle).toHaveBeenCalledWith({ ...request, settlement: RELEASE });
  });

  it('releases a job the admin switch cancelled before it searched', async () => {
    job();
    harness.state.settings.enabled = false;

    await harness.worker.processNext();

    expect(harness.store.job().stopReason).toBe(DeepJobStopReason.FEATURE_SWITCHED_OFF);
    expect(allowance.settle).toHaveBeenCalledWith({ ...request, settlement: RELEASE });
  });

  it('leaves the end intact and the settlement owed when auth-service is down at the end', async () => {
    allowance.failSettle = 1;
    job();

    await harness.worker.processNext();

    expect(harness.store.job().status).toBe(ResearchJobStatus.COMPLETED);
    expect(harness.store.job().settledAt).toBeNull();
    expect(harness.events.finished).toHaveBeenCalledOnce();
    expect(harness.notify).toHaveBeenCalledOnce();
  });

  it('settles an administrator job without calling auth-service', async () => {
    job({ billing: ResearchJobBilling.EXEMPT });

    await harness.worker.processNext();

    expect(allowance.settle).not.toHaveBeenCalled();
    expect(harness.store.job().settledAt).not.toBeNull();
  });

  it('runs a job on its own budget, never on the owner allowance', async () => {
    const { isOnJobBudget } =
      await import('../../../common/utilities/deep-job-budget-scope.utility');
    const seen: boolean[] = [];
    harness.executeExpansion.mockImplementation(async (userId: string) => {
      seen.push(isOnJobBudget(userId));
      return { providers: [], results: [] };
    });
    job();

    await harness.worker.processNext();

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);
  });
});

it('builds on the same service in the loop and the end manager', () => {
  const t = makeAdmission();
  expect(t.settlement).toBeInstanceOf(DeepJobSettlementService);
});

// Every status a stored row can have, for both ways a job is paid for, and exactly what auth-service is told.
describe('rows as they are stored today settle the same, queued to finished (DR-102)', () => {
  const { QUEUED, RUNNING, WRITING, COMPLETED, COMPLETED_PARTIAL, CANCELLED, FAILED } =
    ResearchJobStatus;
  const nothingSearched = {
    queriesUsed: 0,
    searchCalls: 0,
    sourcesFound: 0,
    reportMarkdown: null,
  };

  describe.each([ResearchJobBilling.INCLUDED, ResearchJobBilling.PAID])('a %s row', (billing) => {
    it.each([
      ['queued', QUEUED, {}, null],
      ['running', RUNNING, {}, null],
      ['having its report written', WRITING, {}, null],
      ['completed with a report', COMPLETED, {}, CONSUME],
      ['partial with a report', COMPLETED_PARTIAL, {}, CONSUME],
      ['completed without a report', COMPLETED, { reportMarkdown: null }, RELEASE],
      ['cancelled before any search', CANCELLED, nothingSearched, RELEASE],
      ['cancelled after a search, no report', CANCELLED, { reportMarkdown: null }, CONSUME],
      ['failed', FAILED, {}, RELEASE],
    ])('%s', async (_name, status, overrides, expected) => {
      const t = makeAdmission();
      const job = t.store.addFinished({
        userId: 'user-1',
        requestKey: 'chat:m1',
        billing,
        status,
        sourcesFound: 10,
        queriesUsed: 20,
        searchCalls: 20,
        searchesAnswered: 20,
        failedQueries: 0,
        costMicroUsd: 700_000n,
        reportMarkdown: 'the report',
        ...overrides,
      });

      await expect(t.settlement.settle(job.id)).resolves.toBe(expected !== null);

      expect(t.allowance.settleCalls).toEqual(
        expected === null
          ? []
          : [
              {
                userId: 'user-1',
                requestId: 'chat:m1',
                settlement: expected,
                ...(expected === CONSUME ? { spentMicroUsd: 700_000 } : {}),
              },
            ],
      );
    });
  });
});
