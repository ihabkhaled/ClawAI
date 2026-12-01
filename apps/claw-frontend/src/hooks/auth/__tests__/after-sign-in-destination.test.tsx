import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Permission, UserRole } from '@/enums';
import { useLogin } from '@/hooks/auth/use-login';
import { useRedirectIfAuthenticated } from '@/hooks/auth/use-redirect-if-authenticated';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';
import type { LoginBotCheckHooks } from '@/types/bot-check.types';

/** A `returnTo` of the dashboard (an expired session, an old link) must not strand an ordinary user. */
const push = vi.fn();
const replace = vi.fn();
let returnTo: string | null = null;
let grants: Permission[] = [];

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => '/ar/login',
  useSearchParams: () => ({ get: () => returnTo }),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/utilities/credential-storage.utility', () => ({ saveCredential: vi.fn() }));
vi.mock('@/services/auth/auth.service', async () => {
  const { useAuthStore: store } = await import('@/stores/auth.store');
  return {
    authService: {
      loginWithBotCheck: async () => {
        store.getState().setAuth({
          accessToken: 'a',
          refreshToken: 'r',
          user: { id: 'u1', role: UserRole.USER, permissions: grants } as unknown as UserProfile,
          persistent: true,
        });
        return {};
      },
    },
  };
});

const wrapper = ({ children }: { children: ReactNode }): React.ReactElement => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

async function signIn(): Promise<void> {
  const { result } = renderHook(() => useLogin({} as LoginBotCheckHooks), { wrapper });
  act(() => result.current.login({ email: 'u@claw.local', password: 'x' }));
  await waitFor(() => expect(push).toHaveBeenCalled());
}

describe('where signing in lands', () => {
  beforeEach(() => {
    push.mockReset();
    replace.mockReset();
    returnTo = null;
    grants = [Permission.CHAT_USE];
    useAuthStore.getState().clearAuth();
  });

  afterEach(() => useAuthStore.getState().clearAuth());

  it.each([
    [null, '/ar/chat'],
    ['/en/dashboard', '/en/chat'],
    ['/dashboard?tab=1', '/ar/chat'],
    ['/ar/files', '/ar/files'],
  ])('sends an ordinary user with returnTo=%s to %s', async (value, expected) => {
    returnTo = value;
    await signIn();

    expect(push).toHaveBeenCalledWith(expected);
  });

  it('keeps the dashboard for a user who may open it', async () => {
    grants = [Permission.VIEW_DASHBOARD];
    returnTo = '/en/dashboard';
    await signIn();

    expect(push).toHaveBeenCalledWith('/en/dashboard');
  });

  it('applies the same rule to an already signed-in visitor of the sign-in page', async () => {
    returnTo = '/de/dashboard';
    act(() =>
      useAuthStore.getState().setAuth({
        accessToken: 'a',
        refreshToken: 'r',
        user: { id: 'u1', role: UserRole.USER, permissions: [] } as unknown as UserProfile,
        persistent: true,
      }),
    );
    renderHook(() => useRedirectIfAuthenticated(), { wrapper });

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/de/chat'));
    expect(replace).toHaveBeenCalledTimes(1);
  });
});
