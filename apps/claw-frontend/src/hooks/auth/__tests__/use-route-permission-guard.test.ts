import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Permission, PlanFeature, UserRole } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { useRoutePermissionGuard } from '@/hooks/auth/use-route-permission-guard';
import { useAuthStore } from '@/stores/auth.store';
import type { UserEntitlements, UserProfile } from '@/types';

// ---- mock next/navigation ----
let mockPathname = '/chat';

vi.mock('next/navigation', () => ({
  usePathname: (): string => mockPathname,
}));

// ---- mock the entitlements repository so usePlanFeatures resolves ----
const mockEntitlements = vi.fn();
const mockMe = vi.fn();
vi.mock('@/repositories/auth/auth.repository', () => ({
  authRepository: {
    entitlements: (...args: unknown[]) => mockEntitlements(...args),
    me: (...args: unknown[]) => mockMe(...args),
  },
}));

const USER_PERMISSIONS: Permission[] = [
  Permission.CHAT_USE,
  Permission.CHAT_READ_OWN,
  Permission.CHAT_DELETE_OWN,
  Permission.WORKSPACE_VIEW,
  Permission.WORKSPACE_APP_CONFIG_VIEW,
  Permission.WORKSPACE_CONNECT_OWN,
  Permission.WORKSPACE_READ_OWN,
  Permission.WORKSPACE_SYNC_OWN,
  Permission.WORKSPACE_ACTION_OWN,
  Permission.MODEL_USE_ALLOWED,
  Permission.AGENT_USE,
];

const makeUser = (role: UserRole, permissions: Permission[]): UserProfile =>
  ({
    id: 'u1',
    email: 'u@x.com',
    username: 'u',
    role,
    permissions,
    mustChangePassword: false,
    languagePreference: 'EN',
    appearancePreference: 'SYSTEM',
  }) as unknown as UserProfile;

const setUser = (user: UserProfile): void => {
  act(() => {
    useAuthStore.getState().setAuth({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      user,
      persistent: true,
    });
  });
};

const entWithGates = (gates: Record<string, boolean>): UserEntitlements =>
  ({
    userId: 'u1',
    role: 'USER',
    isAdmin: false,
    permissions: [],
    plan: { id: 'p1', slug: 'free', name: 'Free', featureGates: gates },
    allowedModels: [],
    allowedProviders: [],
    quota: { dailyLimit: 1000, used: 0, remaining: 1000, unlimited: false },
  }) as unknown as UserEntitlements;

function makeWrapper(): (props: { children: ReactNode }) => ReactElement {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }): ReactElement {
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  };
}

describe('useRoutePermissionGuard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMe.mockImplementation(() => new Promise(() => undefined));
    mockPathname = '/chat';
    act(() => {
      useAuthStore.getState().clearAuth();
    });
  });

  afterEach(() => {
    act(() => {
      useAuthStore.getState().clearAuth();
    });
  });

  it('allows an open route (no permission required) for a normal USER', async () => {
    setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
    mockEntitlements.mockResolvedValue(entWithGates({}));
    mockPathname = '/chat';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.allowed).toBe(true);
    });
    expect(result.current.requiredPermission).toBeNull();
    expect(result.current.requiredFeature).toBeNull();
  });

  it('blocks a gated route the USER lacks (connectors)', async () => {
    setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
    mockEntitlements.mockResolvedValue(entWithGates({}));
    mockPathname = '/connectors';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.allowed).toBe(false);
    });
    expect(result.current.requiredPermission).toBe(Permission.ADMIN_CONNECTORS_MANAGE);
    expect(result.current.requiredFeature).toBeNull();
  });

  it('allows a gated route the USER holds the permission for', async () => {
    setUser(makeUser(UserRole.USER, [...USER_PERMISSIONS, Permission.MEMORY_USE]));
    mockEntitlements.mockResolvedValue(entWithGates({}));
    mockPathname = '/memory';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.allowed).toBe(true);
    });
    expect(result.current.requiredPermission).toBe(Permission.MEMORY_USE);
  });

  it('always allows an ADMIN, even on the most-gated route', async () => {
    setUser(makeUser(UserRole.ADMIN, []));
    mockEntitlements.mockResolvedValue(entWithGates({}));
    mockPathname = '/admin/plans';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.allowed).toBe(true);
    });
    expect(result.current.requiredPermission).toBe(Permission.ADMIN_PLANS_MANAGE);
  });

  it('blocks /chat/compare when the plan locks allowCompareMode', async () => {
    setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
    mockEntitlements.mockResolvedValue(entWithGates({ allowCompareMode: false }));
    mockPathname = '/chat/compare';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.allowed).toBe(false);
    expect(result.current.requiredPermission).toBeNull();
    expect(result.current.requiredFeature).toBe(PlanFeature.ALLOW_COMPARE_MODE);
  });

  it('allows /chat/compare when the plan unlocks allowCompareMode', async () => {
    setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
    mockEntitlements.mockResolvedValue(entWithGates({ allowCompareMode: true }));
    mockPathname = '/chat/compare';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.allowed).toBe(true);
    });
    expect(result.current.requiredFeature).toBe(PlanFeature.ALLOW_COMPARE_MODE);
  });

  it('blocks /chat/verify for a USER who lacks VERIFIER_USE and allowVerifier', async () => {
    // Verifier Lab is gated by its OWN permission (VERIFIER_USE) + plan
    // feature (allowVerifier) — independent of the per-lane Judge / Critic
    // toggles in compare mode which keep their allowJudgeMode /
    // allowCriticReview / JUDGE_USE gates. USER_PERMISSIONS does not include
    // VERIFIER_USE, so a normal user must be blocked here even with
    // allowJudgeMode unlocked.
    setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
    mockEntitlements.mockResolvedValue(entWithGates({ allowJudgeMode: true }));
    mockPathname = '/chat/verify';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.allowed).toBe(false);
    expect(result.current.requiredPermission).toBe(Permission.VERIFIER_USE);
    expect(result.current.requiredFeature).toBe(PlanFeature.ALLOW_VERIFIER);
  });

  it('blocks /chat/verify when the USER holds VERIFIER_USE but the plan feature is still locked', async () => {
    setUser(makeUser(UserRole.USER, [...USER_PERMISSIONS, Permission.VERIFIER_USE]));
    mockEntitlements.mockResolvedValue(entWithGates({ allowVerifier: false }));
    mockPathname = '/chat/verify';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.allowed).toBe(false);
  });

  it('allows /chat/verify only once the USER holds both VERIFIER_USE and allowVerifier', async () => {
    setUser(makeUser(UserRole.USER, [...USER_PERMISSIONS, Permission.VERIFIER_USE]));
    mockEntitlements.mockResolvedValue(entWithGates({ allowVerifier: true }));
    mockPathname = '/chat/verify';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.allowed).toBe(true);
    });
  });

  it('allows ADMIN on /chat/compare even when no entitlements have arrived (admin bypass)', async () => {
    setUser(makeUser(UserRole.ADMIN, []));
    mockEntitlements.mockResolvedValue(entWithGates({ allowCompareMode: false }));
    mockPathname = '/chat/compare';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.allowed).toBe(true);
    });
    expect(result.current.requiredFeature).toBe(PlanFeature.ALLOW_COMPARE_MODE);
  });

  it('denies everything when there is no signed-in user', () => {
    mockPathname = '/memory';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    expect(result.current.allowed).toBe(false);
    expect(result.current.requiredPermission).toBe(Permission.MEMORY_USE);
  });

  it('allows USER on /workspace (WORKSPACE_VIEW is part of the default grant)', async () => {
    setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
    mockEntitlements.mockResolvedValue(entWithGates({}));
    mockPathname = '/workspace';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.allowed).toBe(true);
    });
    expect(result.current.requiredPermission).toBe(Permission.WORKSPACE_VIEW);
  });

  it('allows USER on /workspace/app-configs (WORKSPACE_APP_CONFIG_VIEW is granted)', async () => {
    setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
    mockEntitlements.mockResolvedValue(entWithGates({}));
    mockPathname = '/workspace/app-configs';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.allowed).toBe(true);
    });
    expect(result.current.requiredPermission).toBe(Permission.WORKSPACE_APP_CONFIG_VIEW);
  });

  it('still blocks USER on /workspace/sync-health (admin observability)', async () => {
    setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
    mockEntitlements.mockResolvedValue(entWithGates({}));
    mockPathname = '/workspace/sync-health';

    const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.allowed).toBe(false);
    });
    expect(result.current.requiredPermission).toBe(Permission.ADMIN_WORKSPACES_VIEW);
  });

  // In the browser every portal address carries its language. Comparing that raw path against the
  // bare prefixes matched nothing, so the gate was off on every real page (2026-12-01).
  describe('language-prefixed addresses', () => {
    it.each(Object.values(Locale))('blocks /%s/connectors for an ordinary user', async (locale) => {
      setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
      mockEntitlements.mockResolvedValue(entWithGates({}));
      mockPathname = `/${locale}/connectors`;

      const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
      expect(result.current.allowed).toBe(false);
      expect(result.current.requiredPermission).toBe(Permission.ADMIN_CONNECTORS_MANAGE);
    });

    it.each([
      ['/en/dashboard', Permission.VIEW_DASHBOARD],
      ['/ar/admin/users/u1/sessions', Permission.ADMIN_USERS_MANAGE],
      ['/de/research/governance', Permission.RESEARCH_PROVIDERS_MANAGE],
      ['/zh/agent/terminal', Permission.AGENT_TERMINAL_USE],
    ])('gates the nested address %s', async (path, permission) => {
      setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
      mockEntitlements.mockResolvedValue(entWithGates({}));
      mockPathname = path;

      const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
      expect(result.current.allowed).toBe(false);
      expect(result.current.requiredPermission).toBe(permission);
    });

    it.each(['/en/chat', '/ar/chat/thread-1', '/fa/settings', '/it/billing', '/ja/threads'])(
      'leaves %s open',
      async (path) => {
        setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
        mockEntitlements.mockResolvedValue(entWithGates({}));
        mockPathname = path;

        const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

        expect(result.current.allowed).toBe(true);
        await waitFor(() => {
          expect(result.current.isLoading).toBe(false);
        });
        expect(result.current.allowed).toBe(true);
      },
    );

    it('keeps an administrator unaffected', async () => {
      setUser(makeUser(UserRole.ADMIN, []));
      mockEntitlements.mockResolvedValue(entWithGates({}));
      mockPathname = '/en/dashboard';

      const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

      expect(result.current.allowed).toBe(true);
    });
  });

  describe('before the permissions are known', () => {
    it('neither shows nor refuses a gated page while the profile is still loading', () => {
      setUser({ ...makeUser(UserRole.USER, []), permissions: undefined });
      mockEntitlements.mockResolvedValue(entWithGates({}));
      mockPathname = '/en/files';

      const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

      expect(result.current.allowed).toBe(false);
      expect(result.current.isLoading).toBe(true);
    });

    it('opens the page once the profile brings the permission', async () => {
      setUser({ ...makeUser(UserRole.USER, []), permissions: undefined });
      mockEntitlements.mockResolvedValue(entWithGates({}));
      mockMe.mockResolvedValue(makeUser(UserRole.USER, [Permission.FILES_USE]));
      mockPathname = '/en/files';

      const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

      await waitFor(() => {
        expect(result.current.allowed).toBe(true);
      });
    });

    it('never shows a plan-gated page while the plan is still loading', () => {
      setUser(makeUser(UserRole.USER, USER_PERMISSIONS));
      mockEntitlements.mockImplementation(() => new Promise(() => undefined));
      mockPathname = '/en/chat/compare';

      const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });

      expect(result.current.allowed).toBe(false);
      expect(result.current.isLoading).toBe(true);
    });
  });

  describe('which kind of refusal it is', () => {
    const decide = async (path: string, permissions: Permission[]) => {
      setUser(makeUser(UserRole.USER, permissions));
      mockPathname = path;
      const { result } = renderHook(() => useRoutePermissionGuard(), { wrapper: makeWrapper() });
      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
      return result.current.lockedPlanFeature;
    };

    it('names the plan feature when the plan is the only thing missing', async () => {
      mockEntitlements.mockResolvedValue(entWithGates({}));

      await expect(
        decide('/en/chat/verify', [...USER_PERMISSIONS, Permission.VERIFIER_USE]),
      ).resolves.toBe(PlanFeature.ALLOW_VERIFIER);
    });

    it.each([
      ['the role lacks it too', '/en/chat/verify', {}],
      ['only the role lacks it', '/en/chat/verify', { allowVerifier: true }],
      ['the page has no plan gate', '/en/connectors', {}],
      ['the page is open', '/en/chat', {}],
    ])('names none when %s', async (_why, path, gates) => {
      mockEntitlements.mockResolvedValue(entWithGates(gates));

      await expect(decide(path, USER_PERMISSIONS)).resolves.toBeNull();
    });

    it('names none when the plan could not be read', async () => {
      mockEntitlements.mockRejectedValue(new Error('503'));

      await expect(decide('/en/chat/compare', USER_PERMISSIONS)).resolves.toBeNull();
    });
  });
});
