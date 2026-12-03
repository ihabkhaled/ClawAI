import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { usePasswordChangeHold } from '@/hooks/auth/use-password-change-hold';
import { usePresenceHeartbeat } from '@/hooks/auth/use-presence-heartbeat';
import { useNotificationBell } from '@/hooks/notifications/use-notification-bell';
import { useEntitlements } from '@/hooks/plans/use-entitlements';
import { queryKeys } from '@/repositories/shared/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import type { User, UserProfile } from '@/types';

const { entitlements, list, sendHeartbeat } = vi.hoisted(() => ({
  entitlements: vi.fn(),
  list: vi.fn(),
  sendHeartbeat: vi.fn(),
}));
let mockPathname = '/en/chat';

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/repositories/auth/auth.repository', () => ({ authRepository: { entitlements } }));
vi.mock('@/repositories/notifications/notifications.repository', () => ({
  notificationsRepository: { list },
}));
vi.mock('@/repositories/presence/presence.repository', () => ({
  presenceRepository: { sendHeartbeat },
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));

function account(mustChangePassword: boolean): void {
  useAuthStore.getState().setAuth({
    accessToken: 'token',
    refreshToken: 'refresh',
    user: { id: 'u1', mustChangePassword } as unknown as UserProfile,
    persistent: true,
  });
}

describe('while a password change is forced', () => {
  let queryClient: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const useShell = () => {
    usePresenceHeartbeat();
    useEntitlements();
    useNotificationBell();
    return usePasswordChangeHold();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    entitlements.mockResolvedValue({});
    list.mockResolvedValue({ unreadCount: 0, items: [], nextCursor: null });
    sendHeartbeat.mockResolvedValue(undefined);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mockPathname = '/en/chat';
  });

  it('reads no plan, no notifications and sends no heartbeat', async () => {
    account(true);
    const { result } = renderHook(useShell, { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(entitlements).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
    expect(sendHeartbeat).not.toHaveBeenCalled();
    expect(result.current).toBe(true);
  });

  it('draws only the change page', () => {
    account(true);
    mockPathname = '/ar/settings/change-password';
    const { result } = renderHook(() => usePasswordChangeHold(), { wrapper });

    expect(result.current).toBe(false);
  });

  it('brings the cached profile in line so the redirect guard sees the flag', async () => {
    queryClient.setQueryData(queryKeys.auth.me, { id: 'u1', mustChangePassword: false });
    account(true);
    renderHook(() => usePasswordChangeHold(), { wrapper });

    await waitFor(() => {
      expect(queryClient.getQueryData<User>(queryKeys.auth.me)?.mustChangePassword).toBe(true);
    });
    expect(queryClient.getQueryState(queryKeys.auth.me)?.isInvalidated).toBe(true);
  });

  it('starts them again once the flag is cleared', async () => {
    account(false);
    const { result } = renderHook(useShell, { wrapper });

    await waitFor(() => expect(entitlements).toHaveBeenCalled());
    expect(list).toHaveBeenCalled();
    expect(sendHeartbeat).toHaveBeenCalled();
    expect(result.current).toBe(false);
  });
});
