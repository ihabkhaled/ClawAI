import {
  FeatureAccessState,
  FeatureDenialReason,
  Permission,
  ProductFeature,
} from '@claw/shared-types';
import { resolveEntitlementFeatureAccess } from '../helpers';
import type { UserEntitlements } from '../types';

function entitlements(overrides: Partial<UserEntitlements>): UserEntitlements {
  return {
    userId: 'u1',
    role: 'USER',
    isAdmin: false,
    permissions: [Permission.LIVE_USE],
    plan: null,
    allowedModels: [],
    allowedProviders: [],
    quota: { dailyLimit: 0, used: 0, remaining: 0, unlimited: false, adminBypass: false },
    ...overrides,
  };
}

describe('resolveEntitlementFeatureAccess', () => {
  it('denies and hides when the payload carries no featureAccess (older auth-service)', () => {
    expect(
      resolveEntitlementFeatureAccess(entitlements({}), ProductFeature.LIVE_VIDEOS, true),
    ).toEqual({
      allowed: false,
      state: FeatureAccessState.HIDDEN,
      reason: FeatureDenialReason.PLAN_HIDDEN,
    });
  });

  it('reads the plan state of the asked feature only', () => {
    const ent = entitlements({
      featureAccess: {
        LIVE_VIDEOS: FeatureAccessState.LOCKED,
        HIGHLIGHTS: FeatureAccessState.ENABLED,
      },
    });
    expect(resolveEntitlementFeatureAccess(ent, ProductFeature.LIVE_VIDEOS, true).reason).toBe(
      FeatureDenialReason.PLAN_LOCKED,
    );
  });

  it('allows an enabled feature and applies the platform switch to administrators', () => {
    const feature = ProductFeature.LIVE_VIDEOS;
    const ent = entitlements({ featureAccess: { LIVE_VIDEOS: FeatureAccessState.ENABLED } });
    expect(resolveEntitlementFeatureAccess(ent, feature, true).allowed).toBe(true);
    const admin = entitlements({ isAdmin: true, permissions: [] });
    expect(resolveEntitlementFeatureAccess(admin, feature, true).allowed).toBe(true);
    expect(resolveEntitlementFeatureAccess(admin, feature, false).reason).toBe(
      FeatureDenialReason.PLATFORM_CLOSED,
    );
  });
});
