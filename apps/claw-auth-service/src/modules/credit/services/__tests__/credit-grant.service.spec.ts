import { vi } from 'vitest';
import { BillingIntervalKind, type UserCreditWallet } from '../../../../generated/prisma';
import { CreditGrantService } from '../credit-grant.service';
import { currentGrantPeriodKey } from '../../utilities/credit-period.utility';

const PRO_GRANT_MICRO_USD = 5_000_000n;

function wallet(overrides: Partial<UserCreditWallet> = {}): UserCreditWallet {
  return {
    id: 'w1',
    userId: 'u1',
    grantMicroUsd: PRO_GRANT_MICRO_USD,
    purchasedMicroUsd: 0n,
    reservedMicroUsd: 0n,
    periodGrantMicroUsd: PRO_GRANT_MICRO_USD,
    periodKey: currentGrantPeriodKey(new Date()),
    grantResetsAt: new Date(),
    lifetimeGrantedMicroUsd: PRO_GRANT_MICRO_USD,
    lifetimePurchasedMicroUsd: 0n,
    lifetimeConsumedMicroUsd: 0n,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as UserCreditWallet;
}

describe('CreditGrantService — mid-period plan changes', () => {
  const wallets = { ensure: vi.fn(), applyPeriodRoll: vi.fn() };
  const walletRepository = { findStalePeriodWallets: vi.fn(), sumGrantSpentSince: vi.fn() };
  const plans = { findEffectiveForUser: vi.fn(), findDefault: vi.fn(), findPaidWindow: vi.fn() };
  const planBilling = { findActivePrice: vi.fn() };
  const events = { publishGrantRenewed: vi.fn() };

  function makeService(): CreditGrantService {
    return new CreditGrantService(
      wallets as never,
      walletRepository as never,
      plans as never,
      planBilling as never,
      events as never,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    plans.findPaidWindow.mockResolvedValue(null);
    plans.findEffectiveForUser.mockResolvedValue({
      id: 'free',
      slug: 'free',
      paygCreditPercentBps: 3000,
    });
    wallets.applyPeriodRoll.mockImplementation(async (input: { newGrantMicroUsd: bigint }) =>
      wallet({
        grantMicroUsd: input.newGrantMicroUsd,
        periodGrantMicroUsd: input.newGrantMicroUsd,
      }),
    );
  });

  it('takes the grant back when the user drops to an unpriced plan mid-period', async () => {
    // The reported bug: a Free account still holding a Pro plan's connector
    // credit, and spending it on paid models until the month turned.
    wallets.ensure.mockResolvedValue(wallet());
    planBilling.findActivePrice.mockResolvedValue(null);

    const balances = await makeService().ensureCurrentPeriod('u1');

    expect(wallets.applyPeriodRoll).toHaveBeenCalledWith(
      expect.objectContaining({ newGrantMicroUsd: 0n, expiringMicroUsd: PRO_GRANT_MICRO_USD }),
    );
    expect(balances.availableMicroUsd).toBe(0n);
  });

  it.each([
    [1_000_000n, 2_000_000n],
    [4_000_000n, 0n],
  ])('does not give back what was spent when the plan shrinks (%s spent)', async (spent, left) => {
    wallets.ensure.mockResolvedValue(wallet({ grantMicroUsd: PRO_GRANT_MICRO_USD - spent }));
    planBilling.findActivePrice.mockResolvedValue({ amountMinor: 1_000 });

    await makeService().ensureCurrentPeriod('u1');

    expect(wallets.applyPeriodRoll).toHaveBeenCalledWith(
      expect.objectContaining({ newGrantMicroUsd: left, periodGrantMicroUsd: 3_000_000n }),
    );
  });

  it('keeps what an open hold took from the grant when the plan shrinks', async () => {
    wallets.ensure.mockResolvedValue(
      wallet({ grantMicroUsd: 2_000_000n, reservedMicroUsd: 1_500_000n }),
    );
    planBilling.findActivePrice.mockResolvedValue({ amountMinor: 1_000 });

    await makeService().ensureCurrentPeriod('u1');

    expect(wallets.applyPeriodRoll).toHaveBeenCalledWith(
      expect.objectContaining({ expiringMicroUsd: 2_000_000n, newGrantMicroUsd: 1_500_000n }),
    );
  });

  it('leaves an unchanged plan alone', async () => {
    wallets.ensure.mockResolvedValue(wallet());
    planBilling.findActivePrice.mockResolvedValue({ amountMinor: 1_667 });

    await makeService().ensureCurrentPeriod('u1');

    expect(wallets.applyPeriodRoll).not.toHaveBeenCalled();
  });

  // A rate an admin saves later applies from the next grant: credit already granted never moves.
  it('keeps this period grant when the plan rate is lowered mid-period', async () => {
    wallets.ensure.mockResolvedValue(
      wallet({ periodGrantPlanId: 'free', periodGrantPercentBps: 3000 }),
    );
    plans.findEffectiveForUser.mockResolvedValue({
      id: 'free',
      slug: 'free',
      paygCreditPercentBps: 1000,
    });
    planBilling.findActivePrice.mockResolvedValue({ amountMinor: 1_667 });

    await makeService().ensureCurrentPeriod('u1');

    expect(wallets.applyPeriodRoll).not.toHaveBeenCalled();
  });

  it('still takes credit back when the plan is reprised lower at the granted rate', async () => {
    wallets.ensure.mockResolvedValue(
      wallet({ periodGrantPlanId: 'free', periodGrantPercentBps: 3000 }),
    );
    planBilling.findActivePrice.mockResolvedValue({ amountMinor: 500 });

    await makeService().ensureCurrentPeriod('u1');

    expect(wallets.applyPeriodRoll).toHaveBeenCalled();
  });

  it('records the plan and rate a new grant was made at', async () => {
    wallets.ensure.mockResolvedValue(wallet({ periodKey: '2000-01' }));
    planBilling.findActivePrice.mockResolvedValue({ amountMinor: 1_667 });

    await makeService().ensureCurrentPeriod('u1');

    expect(wallets.applyPeriodRoll).toHaveBeenCalledWith(
      expect.objectContaining({ periodGrantPlanId: 'free', periodGrantPercentBps: 3000 }),
    );
  });

  it('answers with the wallet the winner rolled when another caller was first', async () => {
    wallets.ensure
      .mockResolvedValueOnce(wallet({ periodKey: '2000-01' }))
      .mockResolvedValue(wallet({ grantMicroUsd: 7n }));
    wallets.applyPeriodRoll.mockResolvedValue(null);
    planBilling.findActivePrice.mockResolvedValue({ amountMinor: 1_667 });

    const balances = await makeService().ensureCurrentPeriod('u1');

    expect(balances.availableMicroUsd).toBe(7n);
    expect(wallets.applyPeriodRoll).toHaveBeenCalledTimes(1);
    expect(events.publishGrantRenewed).not.toHaveBeenCalled();
  });

  it('stops trying after five lost races and answers with the wallet as it stands', async () => {
    wallets.ensure.mockResolvedValue(wallet({ periodKey: '2000-01' }));
    wallets.applyPeriodRoll.mockResolvedValue(null);
    planBilling.findActivePrice.mockResolvedValue({ amountMinor: 1_667 });

    const balances = await makeService().ensureCurrentPeriod('u1');

    expect(balances.availableMicroUsd).toBe(PRO_GRANT_MICRO_USD);
    expect(wallets.applyPeriodRoll).toHaveBeenCalledTimes(5);
    expect(events.publishGrantRenewed).not.toHaveBeenCalled();
  });

  it('counts and announces only the wallets the scheduler rolled itself', async () => {
    const stale = [wallet({ periodKey: '2000-01' }), wallet({ id: 'w2', periodKey: '2000-01' })];
    walletRepository.findStalePeriodWallets.mockResolvedValue(stale);
    wallets.applyPeriodRoll.mockResolvedValueOnce(null).mockResolvedValueOnce(wallet());
    planBilling.findActivePrice.mockResolvedValue({ amountMinor: 1_667 });

    await expect(makeService().renewStalePeriods()).resolves.toBe(1);
    expect(events.publishGrantRenewed).toHaveBeenCalledTimes(1);
  });

  it('grants what is left of the month to a plan that returns after a zero grant', async () => {
    wallets.ensure.mockResolvedValue(wallet({ grantMicroUsd: 0n, periodGrantMicroUsd: 0n }));
    planBilling.findActivePrice.mockResolvedValue({ amountMinor: 1_000 });
    walletRepository.sumGrantSpentSince.mockResolvedValue(1_000_000n);

    await makeService().ensureCurrentPeriod('u1');

    expect(walletRepository.sumGrantSpentSince).toHaveBeenCalledWith(
      'u1',
      new Date(`${currentGrantPeriodKey(new Date())}-01T00:00:00.000Z`),
    );
    expect(wallets.applyPeriodRoll).toHaveBeenCalledWith(
      expect.objectContaining({ newGrantMicroUsd: 2_000_000n, periodGrantMicroUsd: 3_000_000n }),
    );
  });

  it('does NOT roll on an upgrade — that would mint a second full allowance', async () => {
    wallets.ensure.mockResolvedValue(wallet());
    planBilling.findActivePrice.mockResolvedValue({ amountMinor: 100_000 });

    await makeService().ensureCurrentPeriod('u1');

    expect(wallets.applyPeriodRoll).not.toHaveBeenCalled();
    expect(planBilling.findActivePrice).toHaveBeenCalledWith('free', BillingIntervalKind.MONTHLY);
  });
});
