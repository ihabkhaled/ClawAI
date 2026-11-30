// `GET /live/admin/users/:userId/usage`. The real access service and policy rules run; the account
// service and the database are faked.

import { FeatureAccessState, Permission } from '@claw/shared-types';

import { LiveEntitlementsManager } from '../../../access/managers/live-entitlements.manager';
import { LiveAccessService } from '../../../access/services/live-access.service';
import { userIdParamSchema } from '../../dto/admin.dto';
import { AdminUserUsageService } from '../admin-user-usage.service';

const ROW = { freeSecondsPerMonth: 1800, paidMicroUsdPerMinute: 20_000 };

function setup() {
  const adapter = {
    getEntitlements: vi.fn().mockResolvedValue({
      isAdmin: false,
      permissions: [Permission.LIVE_USE],
      featureAccess: { LIVE_VIDEOS: FeatureAccessState.ENABLED },
      plan: { slug: 'pro' },
    }),
  };
  const policy = {
    version: 3,
    config: {
      featureEnabled: true,
      killSwitch: false,
      recordedVideoMaxSeconds: 10_800,
      maxSessionsPerUser: 3,
    },
  };
  const policies = {
    active: vi.fn().mockResolvedValue(policy),
    planPolicy: vi.fn().mockReturnValue({ ...ROW, maxConcurrentSessions: 5 }),
  };
  const repository = {
    months: vi
      .fn()
      .mockResolvedValue([{ month: '2026-11', freeSecondsUsed: 120, paidSeconds: 60 }]),
    chargedSince: vi.fn().mockResolvedValue(20_000n),
    countOpenSessions: vi.fn().mockResolvedValue(1),
  };
  const entitlements = new LiveEntitlementsManager(adapter as never);
  const access = new LiveAccessService(entitlements, policies as never);
  const service = new AdminUserUsageService(
    repository as never,
    entitlements,
    access,
    policies as never,
  );
  return { service, adapter, repository };
}

describe('AdminUserUsageService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the plan, the decision, the plan limits and this month’s use', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-30T12:00:00Z') });
    const { service, repository } = setup();

    await expect(service.usage('user-1')).resolves.toEqual({
      userId: 'user-1',
      planKnown: true,
      planSlug: 'pro',
      accessAllowed: true,
      reason: null,
      limits: { ...ROW, recordedVideoMaxSeconds: 10_800, maxConcurrentSessions: 5 },
      openSessions: 1,
      month: '2026-11',
      chargedMicroUsdThisMonth: 20_000,
      months: [{ month: '2026-11', freeSecondsUsed: 120, paidSeconds: 60 }],
    });
    expect(repository.chargedSince).toHaveBeenCalledWith(
      'user-1',
      new Date('2026-11-01T00:00:00Z'),
    );
  });

  it('keeps the usage and says the plan is unknown, never the default plan', async () => {
    const { service, adapter } = setup();
    adapter.getEntitlements.mockRejectedValue(new Error('auth down'));

    await expect(service.usage('user-1')).resolves.toMatchObject({
      planKnown: false,
      planSlug: null,
      accessAllowed: null,
      reason: null,
      limits: null,
      openSessions: 1,
    });
  });

  it.each(['../x', 'a b', '', 'x'.repeat(65), "1' or '1"])('refuses the user id %o', (id) => {
    expect(userIdParamSchema.safeParse(id).success).toBe(false);
  });
});
