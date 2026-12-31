// The month's plan grant is given once, however many callers arrive together, run through the REAL grant and wallet
// services on a REAL PostgreSQL. Opt-in: GRANT_ROLL_PG=1 starts two throwaway containers and removes them again (or
// uses the throwaway DEEP_RESEARCH_MATRIX_PG_URL and _REDIS_URL); without it, or with no docker daemon, it is skipped.
import { requireRow } from '@claw/shared-utilities';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import { CreditLedgerKind, type UserCreditWallet } from '../../../../generated/prisma';
import {
  assignPlan,
  createUser,
  dockerAvailable,
  DOLLAR,
  ledgerOf,
  type MoneyStack,
  openStack,
  removeContainers,
  type StackUrls,
  startDatabases,
  topUp,
} from '../../../deep-research-allowance/__tests__/deep-research-money.harness';
import { PlanBillingRepository } from '../../../plans/repositories/plan-billing.repository';
import { PlansRepository } from '../../../plans/repositories/plans.repository';
import { CreditWalletRepository } from '../../repositories/credit-wallet.repository';
import { CreditGrantService } from '../credit-grant.service';

const ENABLED = process.env['GRANT_ROLL_PG'] === '1' && dockerAvailable();
const CALLERS = 10;
const OLD_MONTH = '2026-01';

describe.skipIf(!ENABLED)('the plan grant under parallel callers, on a real PostgreSQL', () => {
  let stack: MoneyStack;
  let urls: StackUrls;
  let grants: CreditGrantService;
  let publishGrantRenewed: Mock;

  beforeAll(async () => {
    urls = await startDatabases();
    stack = await openStack(urls);
  }, 300_000);

  afterAll(async () => {
    await stack?.stop();
    await removeContainers(urls?.owned ?? []);
  }, 60_000);

  beforeEach(() => {
    const p = stack.prisma as never;
    publishGrantRenewed = vi.fn().mockResolvedValue(undefined);
    grants = new CreditGrantService(
      stack.wallets,
      new CreditWalletRepository(p),
      new PlansRepository(p),
      new PlanBillingRepository(p),
      { publishGrantRenewed } as never,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const userOn = async (slug: string): Promise<string> => {
    const userId = await createUser(stack);
    await assignPlan(stack, userId, slug);
    return userId;
  };
  const grantOf = async (userId: string): Promise<bigint> =>
    (await grants.resolvePeriodGrant(userId)).amountMicroUsd;
  const together = async (userId: string) =>
    Promise.all(Array.from({ length: CALLERS }, async () => grants.ensureCurrentPeriod(userId)));
  const rowsOf = async (userId: string, kind: CreditLedgerKind): Promise<bigint[]> => {
    const rows = await stack.prisma.orm.public.CreditLedgerEntry.where({ userId, kind })
      .orderBy((row) => row.occurredAt.asc())
      .all();
    return rows.map((row) => row.amountMicroUsd);
  };
  const debit = async (userId: string, amountMicroUsd: bigint): Promise<void> => {
    const wallet = await stack.wallets.ensure(userId);
    await stack.wallets.applyDebit({
      userId,
      walletId: wallet.id,
      amountMicroUsd,
      kind: CreditLedgerKind.ADMIN_ADJUSTMENT,
      grantOnly: true,
      sourceEventId: null,
      actorUserId: userId,
      reason: 'test: spend from the grant',
    });
  };
  /** A wallet granted in an earlier month, with part of that grant already spent. */
  const lastMonth = async (slug: string, spent: bigint): Promise<string> => {
    const userId = await userOn(slug);
    await stack.grants.ensureCurrentPeriod(userId);
    if (spent > 0n) await debit(userId, spent);
    requireRow(
      await stack.prisma.orm.public.UserCreditWallet.where({ userId }).updateFirst({
        periodKey: OLD_MONTH,
      }),
      'UserCreditWallet',
    );
    return userId;
  };
  const balanced = async (userId: string, grant: bigint, purchased = 0n): Promise<void> => {
    const ledger = await ledgerOf(stack, userId);
    expect(ledger.wallet).toEqual({ grant, purchased });
    expect([ledger.grantSum, ledger.purchasedSum]).toEqual([grant, purchased]);
    expect(ledger.sumMicroUsd).toBe(ledger.available);
  };
  /** Lets something else happen right after a caller read the wallet and before it acts on what it read. */
  const afterRead = (happens: () => Promise<void>, times = 1): void => {
    const real = stack.wallets.ensure.bind(stack.wallets);
    let left = times;
    vi.spyOn(stack.wallets, 'ensure').mockImplementation(
      async (userId): Promise<UserCreditWallet> => {
        const wallet = await real(userId);
        if (left > 0) {
          left -= 1;
          const held = left;
          left = 0;
          await happens();
          left = held;
        }
        return wallet;
      },
    );
  };

  it('gives a new user one grant, and every caller the same wallet', async () => {
    const userId = await userOn('pro');
    const grant = await grantOf(userId);
    const answers = await together(userId);
    expect(answers.map((answer) => answer.availableMicroUsd)).toEqual(
      Array.from({ length: CALLERS }, () => grant),
    );
    await expect(rowsOf(userId, CreditLedgerKind.PLAN_GRANT)).resolves.toEqual([grant]);
    await balanced(userId, grant);
    expect(publishGrantRenewed).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['unspent', 0n],
    ['partly spent', DOLLAR],
  ])('starts a new month once with last month %s', async (_name, spent) => {
    const userId = await lastMonth('pro', spent);
    const grant = await grantOf(userId);
    await together(userId);
    await expect(rowsOf(userId, CreditLedgerKind.PLAN_GRANT)).resolves.toEqual([grant, grant]);
    await expect(rowsOf(userId, CreditLedgerKind.GRANT_EXPIRY)).resolves.toEqual([spent - grant]);
    await balanced(userId, grant);
    expect(publishGrantRenewed).toHaveBeenCalledTimes(1);
  });

  it('takes a downgrade within the month once, and keeps both grant rows of that month', async () => {
    const userId = await userOn('pro');
    await stack.grants.ensureCurrentPeriod(userId);
    const pro = await grantOf(userId);
    await assignPlan(stack, userId, 'starter');
    const starter = await grantOf(userId);
    expect(starter).toBeLessThan(pro);
    await together(userId);
    await expect(rowsOf(userId, CreditLedgerKind.PLAN_GRANT)).resolves.toEqual([pro, starter]);
    await expect(rowsOf(userId, CreditLedgerKind.GRANT_EXPIRY)).resolves.toEqual([-pro]);
    await balanced(userId, starter);
  });

  it('lets the scheduler and the requests race for one new month', async () => {
    const userId = await lastMonth('pro', DOLLAR);
    const grant = await grantOf(userId);
    await Promise.all([grants.renewStalePeriods(), together(userId), grants.renewStalePeriods()]);
    await expect(rowsOf(userId, CreditLedgerKind.PLAN_GRANT)).resolves.toEqual([grant, grant]);
    await balanced(userId, grant);
  });

  it('expires only what is left when a spend lands between the read and the roll', async () => {
    const userId = await lastMonth('pro', 0n);
    const grant = await grantOf(userId);
    afterRead(async () => debit(userId, 2n * DOLLAR));
    await expect(grants.ensureCurrentPeriod(userId)).resolves.toMatchObject({
      availableMicroUsd: grant,
    });
    await expect(rowsOf(userId, CreditLedgerKind.GRANT_EXPIRY)).resolves.toEqual([
      2n * DOLLAR - grant,
    ]);
    await balanced(userId, grant);
  });

  it('keeps a top-up and a hold that land between the read and the roll', async () => {
    const userId = await lastMonth('pro', 0n);
    const grant = await grantOf(userId);
    const { id: walletId } = await stack.wallets.ensure(userId);
    afterRead(async () => {
      await topUp(stack, userId, 3n * DOLLAR);
      await stack.wallets.applyHold({
        userId,
        walletId,
        reservationId: `roll-${userId}`,
        requestId: userId,
        provider: 'GEMINI',
        model: 'm',
        surface: 'CHAT',
        workflow: null,
        split: { grantMicroUsd: 0n, purchasedMicroUsd: DOLLAR },
      } as never);
    });
    await grants.ensureCurrentPeriod(userId);
    await balanced(userId, grant, 3n * DOLLAR);
    expect((await ledgerOf(stack, userId)).reserved).toBe(DOLLAR);
  });

  it('answers without an error when the wallet keeps moving, and the next call rolls once', async () => {
    const userId = await lastMonth('pro', 0n);
    const grant = await grantOf(userId);
    afterRead(async () => debit(userId, 1_000n), 50);
    await grants.ensureCurrentPeriod(userId);
    vi.restoreAllMocks();
    await grants.ensureCurrentPeriod(userId);
    await expect(rowsOf(userId, CreditLedgerKind.PLAN_GRANT)).resolves.toEqual([grant, grant]);
    await balanced(userId, grant);
  });

  it('never goes back to an earlier month when one server clock is behind', async () => {
    const userId = await lastMonth('pro', DOLLAR);
    requireRow(
      await stack.prisma.orm.public.UserCreditWallet.where({ userId }).updateFirst({
        periodKey: '2099-01',
      }),
      'UserCreditWallet',
    );
    await together(userId);
    await grants.renewStalePeriods();
    await expect(rowsOf(userId, CreditLedgerKind.PLAN_GRANT)).resolves.toHaveLength(1);
  });

  it('writes nothing for a plan that grants nothing, however often it is asked', async () => {
    const userId = await userOn('free');
    await together(userId);
    await together(userId);
    await expect(rowsOf(userId, CreditLedgerKind.PLAN_GRANT)).resolves.toEqual([]);
    expect(publishGrantRenewed).not.toHaveBeenCalled();
  });
});
