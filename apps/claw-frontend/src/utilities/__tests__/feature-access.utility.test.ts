import { FeatureAccessState, FeatureDenialReason, ProductFeature } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { FeatureAccessStatus, FeaturePageView } from '@/enums/feature-access-status.enum';
import { Permission } from '@/enums/permission.enum';
import type { FeatureAccessResolveInput } from '@/types/feature-access.types';
import {
  resolveFeatureAccessStatus,
  resolveFeaturePageView,
  toFeatureAccessView,
} from '@/utilities/feature-access.utility';

const OPEN = { isOpen: true, isLoading: false, isUnavailable: false };

function input(overrides: Partial<FeatureAccessResolveInput> = {}): FeatureAccessResolveInput {
  return {
    feature: ProductFeature.LIVE_VIDEOS,
    isAdmin: false,
    permissions: [Permission.LIVE_USE],
    planAccess: { LIVE_VIDEOS: FeatureAccessState.ENABLED },
    isEntitlementsLoading: false,
    isEntitlementsError: false,
    platform: OPEN,
    ...overrides,
  };
}

describe('resolveFeatureAccessStatus', () => {
  it('allows when the role grants it and the plan says ENABLED', () => {
    expect(resolveFeatureAccessStatus(input())).toEqual({
      status: FeatureAccessStatus.ALLOWED,
      reason: null,
    });
  });

  it.each([
    [FeatureAccessState.LOCKED, FeatureAccessStatus.LOCKED, FeatureDenialReason.PLAN_LOCKED],
    [FeatureAccessState.HIDDEN, FeatureAccessStatus.HIDDEN, FeatureDenialReason.PLAN_HIDDEN],
  ])('follows the plan state %s', (state, status, reason) => {
    expect(resolveFeatureAccessStatus(input({ planAccess: { LIVE_VIDEOS: state } }))).toEqual({
      status,
      reason,
    });
  });

  it('reads a missing plan state as hidden', () => {
    expect(resolveFeatureAccessStatus(input({ planAccess: undefined })).status).toBe(
      FeatureAccessStatus.HIDDEN,
    );
  });

  it('hides a role denial even when the plan would lock it with an offer', () => {
    expect(
      resolveFeatureAccessStatus(
        input({ permissions: [], planAccess: { LIVE_VIDEOS: FeatureAccessState.LOCKED } }),
      ),
    ).toEqual({ status: FeatureAccessStatus.HIDDEN, reason: FeatureDenialReason.ROLE });
  });

  it('always allows an administrator, but a closed platform applies to them too', () => {
    const admin = input({ isAdmin: true, permissions: [], planAccess: undefined });
    expect(resolveFeatureAccessStatus(admin).status).toBe(FeatureAccessStatus.ALLOWED);
    expect(resolveFeatureAccessStatus({ ...admin, platform: { ...OPEN, isOpen: false } })).toEqual({
      status: FeatureAccessStatus.HIDDEN,
      reason: FeatureDenialReason.PLATFORM_CLOSED,
    });
  });

  it('waits while loading and stays usable when the account cannot be checked', () => {
    expect(resolveFeatureAccessStatus(input({ isEntitlementsLoading: true })).status).toBe(
      FeatureAccessStatus.LOADING,
    );
    expect(resolveFeatureAccessStatus(input({ isEntitlementsError: true })).status).toBe(
      FeatureAccessStatus.UNKNOWN,
    );
    expect(
      resolveFeatureAccessStatus(
        input({ platform: { isOpen: null, isLoading: false, isUnavailable: true } }),
      ).status,
    ).toBe(FeatureAccessStatus.UNKNOWN);
    expect(
      resolveFeatureAccessStatus(input({ isEntitlementsError: true, permissions: [] })),
    ).toEqual({ status: FeatureAccessStatus.HIDDEN, reason: FeatureDenialReason.ROLE });
  });
});

describe('toFeatureAccessView', () => {
  it.each([
    [FeatureAccessStatus.ALLOWED, true, true],
    [FeatureAccessStatus.UNKNOWN, true, true],
    [FeatureAccessStatus.LOCKED, true, false],
    [FeatureAccessStatus.HIDDEN, false, false],
    [FeatureAccessStatus.LOADING, false, false],
  ])('%s lists=%s creates=%s', (status, isListed, canCreate) => {
    const view = toFeatureAccessView(ProductFeature.HIGHLIGHTS, { status, reason: null });
    expect([view.isListed, view.canCreate]).toEqual([isListed, canCreate]);
  });
});

describe('resolveFeaturePageView', () => {
  const hidden = toFeatureAccessView(ProductFeature.HIGHLIGHTS, {
    status: FeatureAccessStatus.HIDDEN,
    reason: FeatureDenialReason.PLAN_HIDDEN,
  });
  const content = { isLoading: false, isError: false, count: 0 };

  it('keeps a hidden page only while there is content to manage', () => {
    expect(resolveFeaturePageView(hidden, content)).toBe(FeaturePageView.UNAVAILABLE);
    expect(resolveFeaturePageView(hidden, { ...content, count: 2 })).toBe(FeaturePageView.PAGE);
    expect(resolveFeaturePageView(hidden, { ...content, isLoading: true })).toBe(
      FeaturePageView.LOADING,
    );
    expect(resolveFeaturePageView(hidden, { ...content, isError: true })).toBe(
      FeaturePageView.PAGE,
    );
  });

  it('shows a locked page with its upgrade offer', () => {
    const locked = toFeatureAccessView(ProductFeature.HIGHLIGHTS, {
      status: FeatureAccessStatus.LOCKED,
      reason: FeatureDenialReason.PLAN_LOCKED,
    });
    expect(resolveFeaturePageView(locked, content)).toBe(FeaturePageView.PAGE);
  });
});
