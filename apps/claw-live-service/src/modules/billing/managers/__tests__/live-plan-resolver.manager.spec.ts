import { LivePlanResolverManager } from '../live-plan-resolver.manager';

function setup() {
  const entitlements = { recent: vi.fn().mockResolvedValue({ planSlug: 'pro' }) };
  const policies = {
    planPolicy: vi.fn().mockReturnValue({ freeSecondsPerMonth: 1, paidMicroUsdPerMinute: 2 }),
  };
  return {
    manager: new LivePlanResolverManager(entitlements as never, policies as never),
    entitlements,
    policies,
  };
}

describe('LivePlanResolverManager', () => {
  it('reads the plan from an entitlements answer at most a minute old', async () => {
    const { manager, entitlements } = setup();
    await expect(manager.planSlug('u1')).resolves.toBe('pro');
    expect(entitlements.recent).toHaveBeenCalledWith('u1', 60_000);
  });

  it('fails, and never answers "no plan", when the plan is unknown', async () => {
    const { manager, entitlements, policies } = setup();
    entitlements.recent.mockRejectedValue(new Error('unavailable'));
    await expect(manager.planSlug('u2')).rejects.toThrow('unavailable');
    await expect(manager.planPolicy({ version: 1, config: {} } as never, 'u2')).rejects.toThrow();
    expect(policies.planPolicy).not.toHaveBeenCalled();
  });

  it('keeps null for a user who really has no plan', async () => {
    const { manager, entitlements } = setup();
    entitlements.recent.mockResolvedValue({ planSlug: null });
    await expect(manager.planSlug('u3')).resolves.toBeNull();
  });

  it('hands the slug to the policy for the plan numbers', async () => {
    const { manager, policies } = setup();
    const policy = { version: 1, config: {} } as never;
    await manager.planPolicy(policy, 'u1');
    expect(policies.planPolicy).toHaveBeenCalledWith(policy, 'pro');
  });
});
