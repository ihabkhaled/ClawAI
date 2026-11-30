import { Permission } from '../../enums/permission.enum';
import {
  FeatureAccessErrorCode,
  FeatureAccessState,
  featureDenialErrorCode,
  FeatureDenialReason,
  PRODUCT_FEATURE_PERMISSION,
  ProductFeature,
  resolveFeatureAccess,
} from '../index';

const base = {
  feature: ProductFeature.THREAD_GENERATION,
  isAdmin: false,
  permissions: [Permission.THREAD_GENERATION_USE],
  planState: FeatureAccessState.ENABLED,
  platformOpen: true,
};

describe('resolveFeatureAccess', () => {
  it('names one permission for every product feature', () => {
    expect(PRODUCT_FEATURE_PERMISSION).toEqual({
      LIVE_VIDEOS: Permission.LIVE_USE,
      HIGHLIGHTS: Permission.HIGHLIGHTS_USE,
      THREAD_GENERATION: Permission.THREAD_GENERATION_USE,
    });
    expect(Object.keys(PRODUCT_FEATURE_PERMISSION).sort()).toEqual(
      Object.values(ProductFeature).sort(),
    );
  });

  it('allows when the platform is open, the role grants it and the plan enables it', () => {
    expect(resolveFeatureAccess(base)).toEqual({
      allowed: true,
      state: FeatureAccessState.ENABLED,
      reason: null,
    });
  });

  it.each(Object.values(ProductFeature))('requires the matching permission for %s', (feature) => {
    const others = Object.values(ProductFeature)
      .filter((other) => other !== feature)
      .map((other) => PRODUCT_FEATURE_PERMISSION[other]);
    expect(resolveFeatureAccess({ ...base, feature, permissions: others })).toEqual({
      allowed: false,
      state: FeatureAccessState.HIDDEN,
      reason: FeatureDenialReason.ROLE,
    });
    const own = [PRODUCT_FEATURE_PERMISSION[feature]];
    expect(resolveFeatureAccess({ ...base, feature, permissions: own }).allowed).toBe(true);
  });

  it.each([FeatureAccessState.ENABLED, FeatureAccessState.LOCKED, FeatureAccessState.HIDDEN])(
    'hides a role denial whatever the plan says (%s)',
    (planState) => {
      expect(resolveFeatureAccess({ ...base, permissions: [], planState })).toEqual({
        allowed: false,
        state: FeatureAccessState.HIDDEN,
        reason: FeatureDenialReason.ROLE,
      });
    },
  );

  it('offers the upgrade when the plan locks the feature', () => {
    expect(resolveFeatureAccess({ ...base, planState: FeatureAccessState.LOCKED })).toEqual({
      allowed: false,
      state: FeatureAccessState.LOCKED,
      reason: FeatureDenialReason.PLAN_LOCKED,
    });
  });

  it.each([FeatureAccessState.HIDDEN, undefined, null, 'ON' as FeatureAccessState])(
    'denies and hides when the plan state is %s',
    (planState) => {
      expect(resolveFeatureAccess({ ...base, planState })).toEqual({
        allowed: false,
        state: FeatureAccessState.HIDDEN,
        reason: FeatureDenialReason.PLAN_HIDDEN,
      });
    },
  );

  it('always allows an administrator, with no permission and no plan', () => {
    const admin = { ...base, isAdmin: true, permissions: [], planState: undefined };
    expect(resolveFeatureAccess(admin).allowed).toBe(true);
  });

  it.each([true, false])(
    'closes everyone when the platform switch is off (admin=%s)',
    (isAdmin) => {
      expect(resolveFeatureAccess({ ...base, isAdmin, platformOpen: false })).toEqual({
        allowed: false,
        state: FeatureAccessState.HIDDEN,
        reason: FeatureDenialReason.PLATFORM_CLOSED,
      });
    },
  );

  it('gives each refusal its own stable code', () => {
    expect(Object.values(FeatureDenialReason).map((r) => featureDenialErrorCode(r))).toEqual([
      FeatureAccessErrorCode.FEATURE_NOT_PERMITTED,
      FeatureAccessErrorCode.FEATURE_NOT_IN_PLAN,
      FeatureAccessErrorCode.FEATURE_NOT_IN_PLAN,
      FeatureAccessErrorCode.FEATURE_PLATFORM_CLOSED,
    ]);
  });
});
