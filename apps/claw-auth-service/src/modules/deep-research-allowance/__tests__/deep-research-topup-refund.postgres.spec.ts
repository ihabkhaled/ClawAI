// One Deep research job paid with several charges (its budget and two top-ups), settled by the REAL allowance, credit
// and ledger code on a REAL PostgreSQL and Redis. Nothing starts a top-up yet, so the rows a top-up leaves
// behind are written here; the charges themselves go through the real wallet.
//
// Opt-in, on throwaway databases only: DEEP_RESEARCH_MATRIX=1 starts them, or name your own with
// DEEP_RESEARCH_MATRIX_PG_URL (auth migrations applied) and DEEP_RESEARCH_MATRIX_REDIS_URL.
import { randomUUID } from 'node:crypto';
import {
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchSettlement as Settle,
} from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  CreditLedgerKind,
  type DeepResearchAdmission,
  DeepResearchExtensionState as Extension,
} from '../../../generated/prisma';
import { CreditLedgerRepository } from '../../credit/repositories/credit-ledger.repository';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { CreditJobRefundService } from '../../credit/services/credit-job-refund.service';
import { DeepResearchAdmissionRepository } from '../repositories/deep-research-admission.repository';
import { DeepResearchExtensionRepository } from '../repositories/deep-research-extension.repository';
import { DeepResearchTopUpSweeperService } from '../services/deep-research-top-up-sweeper.service';
import {
  assignPlan,
  createUser,
  dockerAvailable,
  DOLLAR,
  emptyWallet,
  ledgerOf,
  type MoneyStack,
  openStack,
  removeContainers,
  type StackUrls,
  startDatabases,
  topUp,
} from './deep-research-money.harness';

const GIVEN =
  process.env['DEEP_RESEARCH_MATRIX_PG_URL'] !== undefined &&
  process.env['DEEP_RESEARCH_MATRIX_REDIS_URL'] !== undefined;
const ENABLED = GIVEN || (process.env['DEEP_RESEARCH_MATRIX'] === '1' && dockerAvailable());
const BUDGET = 5n * DOLLAR;
const TOP_UP = 2n * DOLLAR;
const PARALLEL = 20;

describe.skipIf(!ENABLED)('the refund of a job with top-ups, on a real PostgreSQL', () => {
  let stack: MoneyStack;
  let urls: StackUrls;

  beforeAll(async () => {
    urls = await startDatabases();
    stack = await openStack(urls);
  }, 360_000);

  afterAll(async () => {
    await stack?.stop();
    await removeContainers(urls?.owned ?? []);
  }, 60_000);

  type Job = { userId: string; requestId: string; row: DeepResearchAdmission };

  /** A user with exactly `bought` bought credit who bought one job with the $5 budget. */
  async function buyJob(bought: bigint): Promise<Job> {
    const userId = await createUser(stack);
    await assignPlan(stack, userId, 'pro');
    await emptyWallet(stack, userId);
    await topUp(stack, userId, bought);
    const requestId = `job-${randomUUID()}`;
    const answer = await stack
      .build()
      .admit({ userId, requestId, confirmedPaid: true, budgetMicroUsd: Number(BUDGET) });
    expect(answer.outcome).toBe(Outcome.PAID);
    return { userId, requestId, row: await rowOf({ userId, requestId }) };
  }

  const rowOf = (job: { userId: string; requestId: string }): Promise<DeepResearchAdmission> =>
    stack.prisma.orm.public.DeepResearchAdmission.where({
      userId: job.userId,
      requestId: job.requestId,
    })
      .first()
      .then((row) => requireRow(row, 'DeepResearchAdmission'));

  /** What a top-up leaves behind: its charge in the ledger and its row. */
  async function extend(
    job: Job,
    sequence: number,
    state: Extension = Extension.APPLIED,
    attempt = job.row.attempt,
  ): Promise<string> {
    const creditRequestId = `dr:${job.row.id}:${String(attempt)}:x${String(sequence)}`;
    const paid = await stack.credit.charge({
      userId: job.userId,
      creditRequestId,
      priceMicroUsd: TOP_UP,
      since: job.row.createdAt,
    });
    expect(paid).toBe(TOP_UP);
    await stack.prisma.orm.public.DeepResearchBudgetExtension.create({
      admissionId: job.row.id,
      attempt,
      sequence,
      approvalKey: `key-${String(sequence)}`,
      addMicroUsd: TOP_UP,
      expectedTotalMicroUsd: BUDGET + TOP_UP * BigInt(sequence),
      creditRequestId,
      state,
    });
    return creditRequestId;
  }

  const consume = (
    job: Job,
    spentMicroUsd: bigint,
  ): ReturnType<ReturnType<MoneyStack['build']>['settle']> =>
    stack.build().settle({
      userId: job.userId,
      requestId: job.requestId,
      settlement: Settle.CONSUME,
      spentMicroUsd: Number(spentMicroUsd),
    });

  const refundRows = (job: Job) =>
    stack.prisma.orm.public.CreditLedgerEntry.where({ userId: job.userId })
      .where((entry) => entry.sourceEventId.like('job-refund:%'))
      .orderBy((entry) => entry.reservationId.asc())
      .all();

  /** The ledger adds up to the wallet, no hold is open and the user is out exactly `drawn`. */
  async function expectPaid(job: Job, drawn: bigint): Promise<void> {
    const ledger = await ledgerOf(stack, job.userId);
    expect(ledger.drawn).toBe(drawn);
    expect(ledger.reserved).toBe(0n);
    expect(ledger.sumMicroUsd).toBe(ledger.available);
    expect([ledger.grantSum, ledger.purchasedSum]).toEqual([
      ledger.wallet.grant,
      ledger.wallet.purchased,
    ]);
  }

  /** What the job keeps for a spend: the spend and the margin frozen on the row, rounded up. */
  const kept = (job: Job, spent: bigint): bigint =>
    (spent * (10_000n + BigInt(job.row.budgetMarginBps ?? 0)) + 9_999n) / 10_000n;

  it('gives one refund across three charges, with the exact total', async () => {
    const job = await buyJob(20n * DOLLAR);
    await extend(job, 1);
    await extend(job, 2);
    const paid = BUDGET + TOP_UP * 2n;

    const answer = await consume(job, 300_000n);

    expect(BigInt(answer.refundedMicroUsd)).toBe(paid - kept(job, 300_000n));
    await expectPaid(job, kept(job, 300_000n));
    expect((await rowOf(job)).keepMicroUsd).toBe(kept(job, 300_000n));
    const rows = await refundRows(job);
    expect(rows).toHaveLength(3);
    expect(rows.map((entry) => entry.sourceEventId)).toContain(
      `job-refund:dr-settle:${job.row.id}:0`,
    );
  });

  it.each([
    ['used more than its first budget', 6_000_000n],
    ['names no spend, so all of it stays paid', null],
  ])('charges into the top-ups when the job %s', async (_name, spent) => {
    const job = await buyJob(20n * DOLLAR);
    await extend(job, 1);
    await extend(job, 2);
    const paid = BUDGET + TOP_UP * 2n;
    const keep = spent === null ? paid : kept(job, spent);

    const answer = await stack.build().settle({
      userId: job.userId,
      requestId: job.requestId,
      settlement: Settle.CONSUME,
      ...(spent === null ? {} : { spentMicroUsd: Number(spent) }),
    });

    expect(BigInt(answer.refundedMicroUsd)).toBe(paid - keep);
    await expectPaid(job, keep);
  });

  it('gives back a charge that landed after its top-up was refused and the job was closed (L7)', async () => {
    const job = await buyJob(20n * DOLLAR);
    await stack.build().settle({
      userId: job.userId,
      requestId: job.requestId,
      settlement: Settle.RELEASE,
    });
    // The slow owner charges now and dies before it gives the charge back.
    await extend(job, 1, Extension.REFUSED);
    await expectPaid(job, TOP_UP);
    const sweeper = new DeepResearchTopUpSweeperService(
      new RedisService(stack.redis),
      new DeepResearchExtensionRepository(
        stack.prisma as never,
        new DeepResearchAdmissionRepository(stack.prisma as never),
      ),
      stack.credit,
      { get: ({ default: value }: { default: unknown }) => value } as never,
    );

    await sweeper.refundRefused(new Date());
    await expectPaid(job, TOP_UP);
    const later = new Date(Date.now() + 3_600_000);
    await Promise.all([sweeper.refundRefused(later), sweeper.refundRefused(later)]);
    await expectPaid(job, 0n);
    const checked = requireRow(
      await stack.prisma.orm.public.DeepResearchBudgetExtension.where({
        admissionId: job.row.id,
      }).first(),
      'DeepResearchBudgetExtension',
    );
    expect(checked.refundCheckedAt).toEqual(later);
  });

  it('never takes back a top-up that joined its job', async () => {
    const job = await buyJob(20n * DOLLAR);
    await extend(job, 1);
    const repository = new DeepResearchExtensionRepository(
      stack.prisma as never,
      new DeepResearchAdmissionRepository(stack.prisma as never),
    );
    const found = await repository.listUnchecked(new Date(Date.now() + 3_600_000), 1_000);
    expect(found.map(({ admission }) => admission.requestId)).not.toContain(job.requestId);
    await expectPaid(job, BUDGET + TOP_UP);
  });

  it('lands once when 20 settlements with different spends arrive together', async () => {
    const job = await buyJob(20n * DOLLAR);
    await extend(job, 1);
    await extend(job, 2);

    const answers = await Promise.all(
      Array.from({ length: PARALLEL }, (_, index) => consume(job, BigInt(index + 1) * 100_000n)),
    );
    const repeat = await consume(job, 1n);

    const keep = (await rowOf(job)).keepMicroUsd ?? 0n;
    expect(keep).toBeGreaterThan(0n);
    const refunded = Number(BUDGET + TOP_UP * 2n - keep);
    expect([...answers, repeat].map((answer) => answer.refundedMicroUsd)).toEqual(
      Array.from({ length: PARALLEL + 1 }, () => refunded),
    );
    await expectPaid(job, keep);
  });

  it('lands once when 20 refunds read the charges in a random order', async () => {
    const job = await buyJob(20n * DOLLAR);
    const requestIds = [job.row.creditRequestId ?? '', await extend(job, 1), await extend(job, 2)];
    const ledger = new CreditLedgerRepository(stack.prisma as never);
    const read = ledger.findHoldsByRequestIds.bind(ledger);
    let turn = 0;
    ledger.findHoldsByRequestIds = async (...args) => {
      const holds = await read(...args);
      const shift = (turn += 1) % holds.length;
      return [...holds.slice(shift), ...holds.slice(0, shift)];
    };
    const refunds = new CreditJobRefundService(ledger, stack.wallets);

    const results = await Promise.allSettled(
      Array.from({ length: PARALLEL }, () =>
        refunds.refund({
          userId: job.userId,
          since: job.row.createdAt,
          requestIds,
          keepMicroUsd: 7_500_000n,
          batchKey: `dr-settle:${job.row.id}:0`,
          kind: CreditLedgerKind.BUDGET_REFUND,
        }),
      ),
    );

    expect(results.some((result) => result.status === 'fulfilled')).toBe(true);
    await expectPaid(job, 7_500_000n);
  });

  it('keeps plan credit of any charge before bought credit', async () => {
    const job = await buyJob(BUDGET);
    const wallet = await stack.wallets.ensure(job.userId);
    await stack.wallets.applyCredit({
      userId: job.userId,
      walletId: wallet.id,
      amountMicroUsd: TOP_UP,
      kind: CreditLedgerKind.PLAN_GRANT,
      toGrant: true,
      sourceEventId: null,
      actorUserId: null,
      reason: null,
    });
    await extend(job, 1);

    await consume(job, 1_000_000n);

    const { wallet: left } = await ledgerOf(stack, job.userId);
    expect(left).toEqual({ grant: TOP_UP - kept(job, 1_000_000n), purchased: BUDGET });
  });

  it('moves nothing while a top-up is undecided, then settles with the amount stored first', async () => {
    const job = await buyJob(20n * DOLLAR);
    await extend(job, 1);
    const undecided = await extend(job, 2, Extension.PENDING);

    const waiting = await consume(job, 300_000n);

    expect(waiting).toMatchObject({ refundPending: true, refundedMicroUsd: 0 });
    expect(await refundRows(job)).toHaveLength(0);

    // The top-up finds the job over: refused, and its own charge goes back.
    await stack.prisma.orm.public.DeepResearchBudgetExtension.where({
      creditRequestId: undecided,
    }).updateAndCount({ state: Extension.REFUSED });
    await stack.credit.refund({
      userId: job.userId,
      creditRequestId: undecided,
      since: job.row.createdAt,
    });
    const answer = await consume(job, 4_000_000n);

    expect(BigInt(answer.refundedMicroUsd)).toBe(BUDGET + TOP_UP - kept(job, 300_000n));
    await expectPaid(job, kept(job, 300_000n));
  });

  it('gives every charge back when the job delivered nothing', async () => {
    const job = await buyJob(20n * DOLLAR);
    await extend(job, 1);
    await extend(job, 2);
    const release = () =>
      stack.build().settle({
        userId: job.userId,
        requestId: job.requestId,
        settlement: Settle.RELEASE,
      });

    const answers = await Promise.all(Array.from({ length: PARALLEL }, release));

    expect(new Set(answers.map((answer) => answer.refundedMicroUsd))).toEqual(
      new Set([Number(BUDGET + TOP_UP * 2n)]),
    );
    await expectPaid(job, 0n);
  });

  it('never touches the charges of an earlier attempt of the same request', async () => {
    const first = await buyJob(20n * DOLLAR);
    await extend(first, 1);
    const service = stack.build();
    const { userId, requestId } = first;
    await service.settle({ userId, requestId, settlement: Settle.RELEASE });
    await expectPaid(first, 0n);
    await service.admit({
      userId,
      requestId,
      confirmedPaid: true,
      budgetMicroUsd: Number(BUDGET),
    });
    const second = { userId, requestId, row: await rowOf(first) };
    expect(second.row).toMatchObject({ attempt: 1, keepMicroUsd: null });

    const answer = await consume(second, 300_000n);

    expect(BigInt(answer.refundedMicroUsd)).toBe(BUDGET - kept(second, 300_000n));
    await expectPaid(second, kept(second, 300_000n));
  });

  it('settles a job without top-ups under the key every earlier image uses, once', async () => {
    const job = await buyJob(20n * DOLLAR);
    // An earlier image ended the job and returned the rest, then stopped before it saved the amount.
    requireRow(
      await stack.prisma.orm.public.DeepResearchAdmission.where({ id: job.row.id }).updateFirst({
        state: 'CONSUMED',
        settledAt: new Date(),
      }),
      'DeepResearchAdmission',
    );
    const before = await consume(job, 300_000n);
    requireRow(
      await stack.prisma.orm.public.DeepResearchAdmission.where({ id: job.row.id }).updateFirst({
        refundedMicroUsd: null,
      }),
      'DeepResearchAdmission',
    );

    const again = await consume(job, 100_000n);

    expect(again.refundedMicroUsd).toBe(before.refundedMicroUsd);
    const rows = await refundRows(job);
    expect(rows.map((entry) => entry.sourceEventId)).toEqual([
      `job-refund:${rows[0]?.reservationId ?? ''}`,
    ]);
    await expectPaid(job, kept(job, 300_000n));
  });
});
