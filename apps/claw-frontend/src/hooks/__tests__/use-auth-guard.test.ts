import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ROUTES } from '@/constants';
import { useAuthGuard } from '@/hooks/auth/use-auth-guard';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';

// ---- mock next/navigation ----
const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => '/chat',
  useRouter: (): { replace: typeof mockReplace } => ({
    replace: mockReplace,
  }),
  useSearchParams: () => new URLSearchParams(),
}));

const startSessionRestore = vi.hoisted(() => vi.fn(() => (): void => undefined));
vi.mock('@/lib/session-restore', () => ({ startSessionRestore }));

const mockUser: UserProfile = {
  id: 'user-1',
  email: 'test@example.com',
  username: 'claw-admin',
  role: 'ADMIN' as UserProfile['role'],
  mustChangePassword: false,
  languagePreference: 'EN' as UserProfile['languagePreference'],
  appearancePreference: 'SYSTEM' as UserProfile['appearancePreference'],
};

describe('useAuthGuard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    act(() => {
      useAuthStore.getState().clearAuth();
    });
  });

  it('returns isReady false before hydration completes', () => {
    // Store starts un-authenticated and persist may not have hydrated yet
    const { result } = renderHook(() => useAuthGuard());

    // Even if persist has already hydrated (in test env it's sync),
    // the user is not authenticated, so isReady should be false
    expect(result.current.isReady).toBe(false);
  });

  it('returns isReady true when authenticated and hydrated', () => {
    // Set up authenticated state before rendering the hook
    act(() => {
      useAuthStore.getState().setAuth({
        accessToken: 'access-token',
        user: mockUser,
        persistent: true,
      });
    });

    const { result } = renderHook(() => useAuthGuard());

    // The persist middleware hydrates synchronously in tests,
    // so after effects run the hook should report ready
    expect(result.current.isReady).toBe(true);
  });

  it('keeps the deep-link fragment in returnTo, once', () => {
    globalThis.location.hash = '#change-request-X';
    renderHook(() => useAuthGuard());
    globalThis.location.hash = '';

    expect(mockReplace.mock.calls[0]?.[0]).toBe('/login?returnTo=%2Fchat%23change-request-X');
  });

  it('redirects to login when not authenticated after hydration', () => {
    // Store is cleared (not authenticated)
    renderHook(() => useAuthGuard());

    // After hydration the effect should redirect
    expect(mockReplace).toHaveBeenCalledWith(`${ROUTES.LOGIN}?returnTo=%2Fchat`);
  });

  it('does not redirect when authenticated', () => {
    act(() => {
      useAuthStore.getState().setAuth({
        accessToken: 'access-token',
        user: mockUser,
        persistent: true,
      });
    });

    renderHook(() => useAuthGuard());

    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('waits for a token after a reload instead of sending the user to sign in', () => {
    act(() => {
      useAuthStore.setState({ isAuthenticated: true, accessToken: null, user: mockUser });
    });

    const { result } = renderHook(() => useAuthGuard());

    expect(result.current.isReady).toBe(false);
    expect(startSessionRestore).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();

    act(() => {
      useAuthStore.setState({ accessToken: 'restored' });
    });
    expect(result.current.isReady).toBe(true);
  });

  it('redirects once the restore finds the session is over', () => {
    act(() => {
      useAuthStore.setState({ isAuthenticated: true, accessToken: null, user: mockUser });
    });
    renderHook(() => useAuthGuard());

    act(() => {
      useAuthStore.getState().clearAuth();
    });

    expect(mockReplace).toHaveBeenCalledWith(`${ROUTES.LOGIN}?returnTo=%2Fchat`);
  });
});
