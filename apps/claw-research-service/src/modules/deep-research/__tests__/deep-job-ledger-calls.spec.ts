/**
 * The paid calls of a ledger job that are not searches: a model call, the social round, a vendor's read of one link,
 * and what settlement does with a call nobody booked. Prices are made up.
 */
import { describe, expect, it, vi } from 'vitest';

import { PlatformContentStatus } from '../../platform-content/enums/platform-content-status.enum';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { DeepJobSocialManager } from '../managers/deep-job-social.manager';
import { DeepJobLedgerService } from '../services/deep-job-ledger.service';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { DeepModelCallService } from '../services/deep-model-call.service';
import { committedMicroUsdOf } from '../utilities/deep-job-limits.utility';
import { readPlatformLink } from '../utilities/deep-job-platform-link.utility';
import { makeJob } from './deep-research-harness';

function ledger(result = DeepJobHoldResult.HELD) {
  const rows = {
    hold: vi.fn(async () => result),
    settle: vi.fn(async () => true),
    release: vi.fn(async () => true),
    unknown: vi.fn(async () => true),
    closeOpen: vi.fn(async () => 1),
  };
  return { rows, service: new DeepJobLedgerService(rows as never) };
}

const job = makeJob({ pricePolicyVersion: 2, leaseToken: 'lease', maxCostMicroUsd: 10_000n });

describe('a model call of a ledger job', () => {
  const session = {
    choice: { inputPerMillionMicroUsd: 1_000_000, outputPerMillionMicroUsd: 1_000_000 },
    connection: {},
    ledgerKey: 'run:run-1',
  } as never;
  const input = {
    system: 's'.repeat(100),
    user: 'u'.repeat(100),
    maxOutputTokens: 100,
    timeoutMs: 9,
  };

  const build = (held: ReturnType<typeof ledger>, complete: () => Promise<unknown>) => {
    const client = { complete: vi.fn(complete) };
    const evidence = { addCost: vi.fn(async () => {}) };
    const claims = { hold: vi.fn(async () => null), settle: vi.fn(async () => {}) };
    const service = new DeepModelCallService(
      client as never,
      claims as never,
      {
        current: async () => ({ settings: { claimCheckDailyCapMicroUsd: 1_000_000 }, plans: [] }),
      } as never,
      { findById: async () => job } as never,
      evidence as never,
      held.service,
    );
    const call = () => service.call(job, session, input, { modelCallCapMicroUsd: 1_000 });
    return { call, client, evidence, claims };
  };
  const reply = async () => ({ content: '{}', inputTokens: 50, outputTokens: 20, sent: true });

  it('is held at its worst case and booked by the ledger alone', async () => {
    const held = ledger();
    const model = build(held, reply);

    await model.call();

    expect(held.rows.hold).toHaveBeenCalledWith(expect.objectContaining({ maxMicroUsd: 300 }));
    expect(held.rows.settle).toHaveBeenCalledWith('job-1', expect.stringMatching(/^m:/u), 70);
    expect(model.evidence.addCost).not.toHaveBeenCalled();
  });

  it('stays unknown when it never answered', async () => {
    const held = ledger();
    const model = build(held, async () => {
      throw new Error('timed out');
    });

    await expect(model.call()).rejects.toThrow('timed out');

    expect(held.rows.unknown).toHaveBeenCalledWith('job-1', expect.stringMatching(/^m:/u), 300);
    expect(held.rows.settle).not.toHaveBeenCalled();
  });

  it.each([
    ['timed out after sending', true, 'unknown'],
    ['was refused or never sent', false, 'release'],
  ] as const)('is not booked to the owner when it %s', async (_name, sent, end) => {
    const held = ledger();
    // What the real client answers: it never throws for a provider's fault.
    const model = build(held, async () => ({
      content: null,
      inputTokens: null,
      outputTokens: null,
      sent,
    }));

    await model.call();

    expect(held.rows[end]).toHaveBeenCalledTimes(1);
    expect(held.rows.settle).not.toHaveBeenCalled();
  });

  it.each([DeepJobHoldResult.NO_ROOM, DeepJobHoldResult.REPEAT])(
    'is not made after %s',
    async (result) => {
      const model = build(ledger(result), reply);

      await expect(model.call()).resolves.toBeNull();

      expect(model.client.complete).not.toHaveBeenCalled();
      expect(model.claims.hold).not.toHaveBeenCalled();
    },
  );
});

describe('the social round of a ledger job', () => {
  const run = async (outcome: unknown, held = ledger()) => {
    const search = vi.fn(async () => outcome as never);
    const manager = new DeepJobSocialManager({ search } as never, undefined, held.service);
    const found = await manager.run(job, 4_000);
    return { found, search, rows: held.rows };
  };

  it('holds the money left and books what was measured, not the estimate', async () => {
    const result = await run({ results: [], costMicroUsd: 500, estimatedMicroUsd: 900 });

    expect(result.rows.hold).toHaveBeenCalledWith(expect.objectContaining({ maxMicroUsd: 4_000 }));
    expect(result.rows.settle).toHaveBeenCalledWith('job-1', 'social', 500);
    expect(result.found.vendorCostMicroUsd).toBe(500);
  });

  it("pays each gap round's question under its own id, so a restart never pays one twice", async () => {
    const search = vi.fn(async () => ({ results: [], costMicroUsd: 70 }) as never);
    const held = ledger();
    const manager = new DeepJobSocialManager({ search } as never, undefined, held.service);

    await manager.run(job, 4_000, { query: 'who pays', round: 2 });

    expect(search).toHaveBeenCalledWith(expect.objectContaining({ query: 'who pays' }));
    expect(held.rows.hold).toHaveBeenCalledWith(
      expect.objectContaining({ operationId: 'social:gap:2' }),
    );
    expect(held.rows.settle).toHaveBeenCalledWith('job-1', 'social:gap:2', 70);
  });

  it('stays unknown when only an estimate exists', async () => {
    const result = await run({ results: [], costMicroUsd: 0, estimatedMicroUsd: 900 });

    expect(result.rows.unknown).toHaveBeenCalledWith('job-1', 'social', 900);
  });

  it('asks nobody without a hold', async () => {
    const result = await run({}, ledger(DeepJobHoldResult.NO_ROOM));

    expect(result.search).not.toHaveBeenCalled();
  });
});

describe('a link read that threw', () => {
  it('says nobody knows what it cost; an answered one does not', async () => {
    const ask = { userId: 'u', jobId: 'j', budgetMicroUsd: 10 };
    const target = { id: 's', url: 'https://a.example/' };

    const threw = await readPlatformLink(
      { read: async () => Promise.reject(new Error('timed out')) } as never,
      target,
      ask,
      () => {},
    );
    const blocked = await readPlatformLink(
      { read: async () => ({ status: PlatformContentStatus.BLOCKED }) } as never,
      target,
      ask,
      () => {},
    );

    expect(threw.unanswered).toBe(true);
    expect(blocked.unanswered).toBeUndefined();
  });
});

describe('what the cap already carries, and settlement', () => {
  it('counts money held and kept for the report with money spent', () => {
    expect(
      committedMicroUsdOf({
        costMicroUsd: 1n,
        heldMicroUsd: 2n,
        finalizationReserveMicroUsd: 3n,
      }),
    ).toBe(6);
  });

  it('tells auth-service what was booked up to the end of the booking, not what was read before it', async () => {
    const held = ledger();
    const ended = (costMicroUsd: bigint) =>
      makeJob({
        status: 'CANCELLED',
        stopReason: 'CANCELLED_BY_USER',
        requestKey: 'key',
        settledAt: null,
        pricePolicyVersion: 2,
        queriesUsed: 1,
        searchCalls: 1,
        costMicroUsd,
      });
    const settle = vi.fn(async () => {});
    const service = new DeepJobSettlementService(
      {
        unsettled: async () => [ended(100n)],
        findById: async () => ended(held.rows.closeOpen.mock.calls.length > 0 ? 400n : 100n),
        markSettled: async () => true,
      } as never,
      { settle } as never,
      undefined,
      undefined,
      held.service,
    );

    await service.retryOwed();

    expect(settle).toHaveBeenCalledWith(expect.objectContaining({ spentMicroUsd: 400 }));
  });

  it('leaves a job without a ledger alone when it settles', async () => {
    const held = ledger();
    const ended = makeJob({ status: 'CANCELLED', requestKey: null, settledAt: null });
    const service = new DeepJobSettlementService(
      { findById: async () => ended, markSettled: async () => false } as never,
      {} as never,
      undefined,
      undefined,
      held.service,
    );

    await service.settle(ended.id);

    expect(held.rows.closeOpen).not.toHaveBeenCalled();
  });
});
