// The bug (design 19, 2026-11-30): when the plan lookup failed, billing silently applied the
// policy's default plan, which has no free seconds. An outage of the account service turned a Free
// user's included minutes into "credits required" (or a default-price charge). An unknown plan now
// settles nothing. The real resolver, entitlements cache and billing service run; only the account
// service, the policy store and the ledger are faked.

import { LiveSettleOutcome } from '../../../../common/enums/live-settle-outcome.enum';
import { LiveSessionState } from '../../../../generated/prisma';
import { LIVE_ACCESS_GRACE_MS } from '../../../access/constants/live-access.constants';
import { LiveEntitlementsManager } from '../../../access/managers/live-entitlements.manager';
import { LivePlanResolverManager } from '../../managers/live-plan-resolver.manager';
import { BillingService } from '../billing.service';

const FREE = { freeSecondsPerMonth: 1800, paidMicroUsdPerMinute: 20_000 };
const DEFAULT = { freeSecondsPerMonth: 0, paidMicroUsdPerMinute: 20_000 };
const session = {
  id: 'sess1',
  userId: 'user1',
  runId: 'run1',
  state: LiveSessionState.ACTIVE,
  paidApprovedAt: null,
  spendingCapMicroUsd: null,
  spentMicroUsd: 0n,
  nextBlockIndex: 0,
  pendingSeconds: 60,
};

function setup() {
  const adapter = {
    getEntitlements: vi
      .fn()
      .mockResolvedValue({ isAdmin: false, permissions: [], plan: { slug: 'free' } }),
  };
  const policies = {
    active: vi.fn().mockResolvedValue({ version: 7, config: { graceSeconds: 60 } }),
    planPolicy: vi.fn((_policy: unknown, slug: string | null) =>
      slug === 'free' ? FREE : DEFAULT,
    ),
  };
  const repository = { findCharge: vi.fn().mockResolvedValue(null), findMonth: vi.fn() };
  const settlement = {
    settle: vi
      .fn()
      .mockResolvedValue({ outcome: LiveSettleOutcome.FREE, state: LiveSessionState.ACTIVE }),
  };
  const plans = new LivePlanResolverManager(
    new LiveEntitlementsManager(adapter as never),
    policies as never,
  );
  const service = new BillingService(
    policies as never,
    plans,
    repository as never,
    settlement as never,
  );
  return { service, adapter, settlement };
}

describe('billing with an unknown plan', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('settles nothing, and never under the default plan, when the plan cannot be read', async () => {
    const { service, adapter, settlement } = setup();
    adapter.getEntitlements.mockRejectedValue(new Error('auth down'));

    await expect(service.settleBlock(session, 60)).resolves.toEqual({
      outcome: LiveSettleOutcome.DEFERRED,
      state: LiveSessionState.ACTIVE,
    });
    expect(settlement.settle).not.toHaveBeenCalled();
  });

  it('answers usage with a 503, never with the default plan numbers', async () => {
    const { service, adapter } = setup();
    adapter.getEntitlements.mockRejectedValue(new Error('auth down'));

    await expect(service.usage('user1')).rejects.toMatchObject({
      status: 503,
      response: { errorCode: 'FEATURE_ACCESS_UNAVAILABLE' },
    });
  });

  it('keeps the last good plan for five minutes of an outage, then defers', async () => {
    vi.useFakeTimers();
    const { service, adapter, settlement } = setup();
    await service.settleBlock(session, 60);
    adapter.getEntitlements.mockRejectedValue(new Error('auth down'));

    vi.advanceTimersByTime(LIVE_ACCESS_GRACE_MS - 1000);
    await service.settleBlock(session, 60);
    expect(settlement.settle).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ plan: FREE }),
    );
    expect(settlement.settle).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(2000);
    await expect(service.settleBlock(session, 60)).resolves.toMatchObject({
      outcome: LiveSettleOutcome.DEFERRED,
    });
    expect(settlement.settle).toHaveBeenCalledTimes(2);
  });
});
