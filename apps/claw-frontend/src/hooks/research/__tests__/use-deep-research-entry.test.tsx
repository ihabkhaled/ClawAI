import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Permission } from '@/enums';
import { DeepResearchAvailability, DeepResearchRefusal } from '@/enums/deep-research.enum';
import {
  useDeepResearchEntry,
  useDeepResearchOffered,
} from '@/hooks/research/use-deep-research-offered';
import type { DeepResearchEligibility } from '@/types/deep-research.types';

const repository = vi.hoisted(() => ({ eligibility: vi.fn() }));
const permissions = vi.hoisted(() => ({
  state: { isAdmin: false, granted: new Set<string>() },
}));

vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repository,
}));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({
    isAdmin: permissions.state.isAdmin,
    isSuperAdmin: false,
    can: (permission: string) => permissions.state.granted.has(permission),
    canAny: () => false,
  }),
}));

const base: DeepResearchEligibility = {
  available: true,
  reason: null,
  caps: null,
  monthlyJobs: null,
  jobsUsedThisMonth: 0,
  pricesSet: false,
};

const wrapper = ({ children }: { children: ReactNode }): React.ReactElement => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

const answer = (patch: Partial<DeepResearchEligibility>): void => {
  repository.eligibility.mockResolvedValue({ ...base, ...patch });
};

describe('who finds Deep research in the menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissions.state.isAdmin = false;
    permissions.state.granted = new Set([Permission.RESEARCH_USE]);
  });

  it('asks nothing of the server for a role that cannot use research', () => {
    permissions.state.granted = new Set();
    const { result } = renderHook(() => useDeepResearchEntry(), { wrapper });
    expect(result.current.offered).toBe(false);
    expect(repository.eligibility).not.toHaveBeenCalled();
  });

  it('shows it to a person it is on for', async () => {
    answer({});
    const { result } = renderHook(() => useDeepResearchOffered(), { wrapper });
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('hides it from a non-admin whenever the switch says no, with no state told', async () => {
    answer({ available: false, reason: DeepResearchRefusal.SWITCHED_OFF });
    const { result } = renderHook(() => useDeepResearchEntry(), { wrapper });
    await waitFor(() => expect(repository.eligibility).toHaveBeenCalled());
    await waitFor(() => expect(result.current.eligibility).not.toBeNull());
    expect(result.current.offered).toBe(false);
    expect(result.current.availability).toBeNull();
  });

  it('tells the menu about old reports of a person who may start nothing', async () => {
    answer({ available: false, reason: DeepResearchRefusal.NOT_ON_PLAN, hasHistory: true });
    const { result } = renderHook(() => useDeepResearchEntry(), { wrapper });
    await waitFor(() => expect(result.current.hasHistory).toBe(true));
    expect(result.current.offered).toBe(false);
  });

  it('never tells a non-admin the state, even if a server sent it', async () => {
    answer({ availability: DeepResearchAvailability.ADMINS });
    const { result } = renderHook(() => useDeepResearchEntry(), { wrapper });
    await waitFor(() => expect(result.current.eligibility).not.toBeNull());
    expect(result.current.availability).toBeNull();
  });

  it('lets an admin always find it: shown and marked off while it is off', async () => {
    permissions.state.isAdmin = true;
    answer({
      available: false,
      reason: DeepResearchRefusal.SWITCHED_OFF,
      availability: DeepResearchAvailability.OFF,
    });
    const { result } = renderHook(() => useDeepResearchEntry(), { wrapper });
    await waitFor(() => expect(result.current.offered).toBe(true));
    expect(result.current.availability).toBe(DeepResearchAvailability.OFF);
  });

  it('marks an admin off even when an older server told no state', async () => {
    permissions.state.isAdmin = true;
    answer({ available: false, reason: DeepResearchRefusal.SWITCHED_OFF });
    const { result } = renderHook(() => useDeepResearchEntry(), { wrapper });
    await waitFor(() => expect(result.current.offered).toBe(true));
    expect(result.current.availability).toBe(DeepResearchAvailability.OFF);
  });

  it('shows an admin the entry in the Admins only state', async () => {
    permissions.state.isAdmin = true;
    answer({ availability: DeepResearchAvailability.ADMINS });
    const { result } = renderHook(() => useDeepResearchEntry(), { wrapper });
    await waitFor(() => expect(result.current.offered).toBe(true));
    expect(result.current.availability).toBe(DeepResearchAvailability.ADMINS);
  });

  it('still hides it from an admin whose plan answer is unreadable', async () => {
    permissions.state.isAdmin = true;
    answer({ available: false, reason: DeepResearchRefusal.PLAN_UNREADABLE });
    const { result } = renderHook(() => useDeepResearchEntry(), { wrapper });
    await waitFor(() => expect(result.current.eligibility).not.toBeNull());
    expect(result.current.offered).toBe(false);
  });
});
