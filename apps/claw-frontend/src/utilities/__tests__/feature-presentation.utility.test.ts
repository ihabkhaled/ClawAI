import { FeatureAccessState, HighlightErrorCode, ProductFeature } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { SIDEBAR_NAV_ITEMS } from '@/constants/sidebar.constants';
import { TOUR_DEFINITIONS } from '@/constants/tours.constants';
import { FeatureAccessStatus } from '@/enums/feature-access-status.enum';
import { Permission } from '@/enums/permission.enum';
import { TourId } from '@/enums/tour-id.enum';
import type { FeatureUsageInput } from '@/types/feature-usage.types';
import { toFeatureAccessView } from '@/utilities/feature-access.utility';
import { highlightPlatformState, livePlatformState } from '@/utilities/feature-platform.utility';
import { featureUsageLines } from '@/utilities/feature-usage.utility';
import { highlightErrorMessageKey } from '@/utilities/highlight-format.utility';
import { liveResolveErrorKey } from '@/utilities/live-request.utility';
import { groupPermissions } from '@/utilities/permission-group.utility';
import { planFeatureRows } from '@/utilities/plan-feature-rows.utility';
import { filterSidebarItems } from '@/utilities/sidebar-visibility.utility';
import { toursForCreatableFeatures } from '@/utilities/tour-feature.utility';

const view = (feature: ProductFeature, status: FeatureAccessStatus) =>
  toFeatureAccessView(feature, { status, reason: null });

describe('platform switches', () => {
  it('keeps Live usable when its config cannot be read', () => {
    expect(
      livePlatformState({ config: null, isLoading: false, isError: true, retry: () => undefined }),
    ).toEqual({ isOpen: null, isLoading: false, isUnavailable: true });
  });

  it('reads "could not check" from Highlight as unknown, not as switched off', () => {
    const state = highlightPlatformState({
      config: {
        featureAvailable: false,
        planAllowed: false,
        accessAllowed: false,
        reason: null,
        refusal: HighlightErrorCode.HIGHLIGHT_POLICY_UNAVAILABLE,
      } as never,
      isLoading: false,
      isError: false,
      retry: () => undefined,
    });
    expect(state.isUnavailable).toBe(true);
  });
});

describe('planFeatureRows', () => {
  const access = {
    LIVE_VIDEOS: FeatureAccessState.ENABLED,
    HIGHLIGHTS: FeatureAccessState.HIDDEN,
    THREAD_GENERATION: FeatureAccessState.ENABLED,
  };

  it('never mentions a hidden feature and names the Thread allowance', () => {
    const rows = planFeatureRows({ featureAccess: access, maxThreadGenerationsPerMonth: 5 });
    expect(rows.map((row) => row.feature)).toEqual([
      ProductFeature.LIVE_VIDEOS,
      ProductFeature.THREAD_GENERATION,
    ]);
    expect(rows[1]).toMatchObject({
      valueKey: 'featureAccess.plan.threadsPerMonth',
      valueParams: { count: 5 },
    });
  });

  it.each([
    [null, null, 'featureAccess.plan.threadsUnlimited'],
    [0, null, 'featureAccess.plan.threadsNone'],
    [null, 1, 'featureAccess.plan.threadsTotal'],
    [2, 10, 'featureAccess.plan.threadsPerMonthAndTotal'],
  ])('month %s, lifetime %s reads %s', (month, lifetime, key) => {
    const rows = planFeatureRows({
      featureAccess: { THREAD_GENERATION: FeatureAccessState.ENABLED },
      maxThreadGenerationsPerMonth: month,
      maxThreadGenerationsLifetime: lifetime,
    });
    expect(rows[0]?.valueKey).toBe(key);
  });

  it('shows a locked feature as not included and nothing for an older catalog', () => {
    expect(
      planFeatureRows({
        featureAccess: { HIGHLIGHTS: FeatureAccessState.LOCKED },
        maxThreadGenerationsPerMonth: null,
      })[0],
    ).toMatchObject({ isIncluded: false, valueKey: 'featureAccess.plan.notIncluded' });
    expect(
      planFeatureRows({ featureAccess: undefined, maxThreadGenerationsPerMonth: null }),
    ).toEqual([]);
  });
});

describe('featureUsageLines', () => {
  const base: FeatureUsageInput = {
    live: view(ProductFeature.LIVE_VIDEOS, FeatureAccessStatus.LOCKED),
    highlights: view(ProductFeature.HIGHLIGHTS, FeatureAccessStatus.HIDDEN),
    threads: view(ProductFeature.THREAD_GENERATION, FeatureAccessStatus.ALLOWED),
    liveUsage: { usage: null, isLoading: false, isError: false },
    highlightLimits: null,
    billingUsage: {
      features: [{ feature: 'THREAD_GENERATION', used: 2, limit: 5, window: 'MONTH' }],
    } as never,
  };

  it('offers the upgrade for a locked feature, skips a hidden one and shows the meter', () => {
    expect(featureUsageLines(base).map((line) => [line.feature, line.valueKey])).toEqual([
      [ProductFeature.LIVE_VIDEOS, 'featureAccess.usage.locked'],
      [ProductFeature.THREAD_GENERATION, 'featureAccess.usage.threadsOfLimit'],
    ]);
  });

  it('says a lifetime allowance is in total', () => {
    const lines = featureUsageLines({
      ...base,
      billingUsage: {
        features: [{ feature: 'THREAD_GENERATION', used: 1, limit: 1, window: 'LIFETIME' }],
      } as never,
    });
    expect(lines.at(-1)?.valueKey).toBe('featureAccess.usage.threadsOfTotal');
  });
});

describe('admin navigation', () => {
  const only =
    (permission: Permission) =>
    (asked: Permission): boolean =>
      asked === permission;

  it('keeps the admin group for an operator with one admin permission', () => {
    const items = filterSidebarItems(
      SIDEBAR_NAV_ITEMS,
      only(Permission.ADMIN_LIVE_MANAGE),
      () => false,
    );
    const admin = items.find((item) => item.labelKey === 'nav.admin');
    expect(admin?.children?.map((child) => child.labelKey)).toEqual(['live.nav.adminLive']);
    expect(admin?.href).toBe('/admin/live');
  });

  it('shows no admin group to an account with no admin permission', () => {
    const items = filterSidebarItems(
      SIDEBAR_NAV_ITEMS,
      () => false,
      () => false,
    );
    expect(items.some((item) => item.labelKey === 'nav.admin')).toBe(false);
  });
});

describe('role editor groups', () => {
  it('puts the three feature permissions under Product features, first', () => {
    const groups = groupPermissions([
      Permission.CHAT_USE,
      Permission.LIVE_USE,
      Permission.HIGHLIGHTS_USE,
      'THREAD_GENERATION_USE',
    ]);
    expect(groups[0]).toEqual({
      groupKey: 'PRODUCT_FEATURES',
      permissions: ['HIGHLIGHTS_USE', 'LIVE_USE', 'THREAD_GENERATION_USE'],
    });
  });
});

describe('tours', () => {
  it('drops creation tours and steps when Threads cannot be created', () => {
    const tours = toursForCreatableFeatures(TOUR_DEFINITIONS, new Set());
    expect(tours.map((tour) => tour.id)).not.toContain(TourId.ThreadCreate);
    expect(tours.map((tour) => tour.id)).not.toContain(TourId.ChatToThread);
    const intro = tours.find((tour) => tour.id === TourId.ThreadsIntro);
    expect(intro?.steps.map((step) => step.id)).toEqual(['welcome', 'list', 'approve']);
  });

  it('keeps every tour when creation is allowed', () => {
    expect(
      toursForCreatableFeatures(TOUR_DEFINITIONS, new Set([ProductFeature.THREAD_GENERATION])),
    ).toEqual(TOUR_DEFINITIONS);
  });
});

describe('feature refusals are translated', () => {
  it.each(['FEATURE_NOT_PERMITTED', 'FEATURE_NOT_IN_PLAN', 'FEATURE_ACCESS_UNAVAILABLE'])(
    '%s has its own sentence in Highlight and Live',
    (code) => {
      expect(highlightErrorMessageKey(code)).toBe(`featureAccess.errors.${code}`);
      expect(liveResolveErrorKey(Object.assign(new Error(code), { code }))).toBe(
        `featureAccess.errors.${code}`,
      );
    },
  );
});
