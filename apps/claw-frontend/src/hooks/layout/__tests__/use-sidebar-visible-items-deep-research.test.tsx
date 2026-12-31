import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchAvailability } from '@/enums/deep-research.enum';
import { useSidebarVisibleItems } from '@/hooks/layout/use-sidebar-visible-items';
import type { DeepResearchEntry } from '@/types/deep-research-hub.types';

const entry = vi.hoisted(() => ({ value: null as unknown as DeepResearchEntry }));

vi.mock('@/hooks/research/use-deep-research-offered', () => ({
  useDeepResearchEntry: () => entry.value,
}));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({
    isAdmin: true,
    isSuperAdmin: true,
    can: () => true,
    canAny: () => true,
  }),
}));
vi.mock('@/hooks/auth/use-plan-features', () => ({ usePlanFeatures: () => ({ has: () => true }) }));
vi.mock('@/hooks/feature-access/use-feature-access', () => ({
  useFeatureAccess: () => ({ isListed: true, isLocked: false }),
}));
vi.mock('@/hooks/health/use-service-availability', () => ({
  useServiceAvailability: () => ({ health: null, isLoading: true }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string) => (key === 'deepResearchHub.sidebarOff' ? 'Off' : key),
  }),
}));

const deepItem = () =>
  renderHook(() => useSidebarVisibleItems()).result.current.items.find(
    (item) => item.href === '/deep-research',
  );

describe('the Deep research entry in the side menu', () => {
  beforeEach(() => {
    entry.value = { offered: true, availability: null, eligibility: null };
  });

  it('is listed with no mark when it is on', () => {
    expect(deepItem()?.badge).toBeUndefined();
  });

  it('is left out for a person it is not offered to', () => {
    entry.value = { offered: false, availability: null, eligibility: null };
    expect(deepItem()).toBeUndefined();
  });

  it('stays for a person who may start nothing but still has old reports', () => {
    entry.value = { offered: false, hasHistory: true, availability: null, eligibility: null };
    expect(deepItem()).toBeDefined();
    expect(deepItem()?.badge).toBeUndefined();
  });

  it('stays for an administrator while it is off, marked Off', () => {
    entry.value = { offered: true, availability: DeepResearchAvailability.OFF, eligibility: null };
    expect(deepItem()?.badge).toBe('Off');
  });

  it('is marked for an administrator in the Admins only state', () => {
    entry.value = {
      offered: true,
      availability: DeepResearchAvailability.ADMINS,
      eligibility: null,
    };
    expect(deepItem()?.badge).toBe('deepResearchHub.state.admins');
  });

  it('carries no mark when it is on for everyone', () => {
    entry.value = {
      offered: true,
      availability: DeepResearchAvailability.EVERYONE,
      eligibility: null,
    };
    expect(deepItem()?.badge).toBeUndefined();
  });
});
