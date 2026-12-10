import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';

const KEY = 'claw-auth-storage';

const mockUser: UserProfile = {
  id: 'user-1',
  email: 'test@example.com',
  username: 'claw-admin',
  role: 'ADMIN' as UserProfile['role'],
  mustChangePassword: false,
  languagePreference: 'EN' as UserProfile['languagePreference'],
  appearancePreference: 'SYSTEM' as UserProfile['appearancePreference'],
};

const signIn = (accessToken = 'access-123', persistent = true): void => {
  act(() => {
    useAuthStore.getState().setAuth({ accessToken, user: mockUser, persistent });
  });
};

const stored = (): Record<string, unknown> =>
  (JSON.parse(localStorage.getItem(KEY) ?? '{}') as { state: Record<string, unknown> }).state;

const writeFromOtherTab = (state: Record<string, unknown>): string => {
  const value = JSON.stringify({ state, version: 0 });
  localStorage.setItem(KEY, value);
  return value;
};

const storageEvent = async (newValue: string | null): Promise<void> => {
  await act(async () => {
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue }));
    await Promise.resolve();
  });
};

const everythingInBrowserStorage = (): string =>
  JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]);

describe('useAuthStore', () => {
  beforeEach(() => {
    act(() => {
      useAuthStore.getState().clearAuth();
    });
  });

  it('starts signed out', () => {
    const state = useAuthStore.getState();
    expect(state.accessToken).toBeNull();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
    expect(state.signedInAt).toBeNull();
  });

  it('setAuth keeps the token in memory and the account in storage', () => {
    signIn('secret-access-token');

    expect(useAuthStore.getState().accessToken).toBe('secret-access-token');
    expect(stored()).toMatchObject({ user: mockUser, isAuthenticated: true, persistent: true });
  });

  it('never writes a token anywhere a script can read it back after a reload', () => {
    signIn('secret-access-token');
    act(() => {
      const { signedInAt, setAccessToken } = useAuthStore.getState();
      setAccessToken('secret-refreshed-token', signedInAt);
      useAuthStore.getState().setUser({ ...mockUser, username: 'again' });
    });

    expect(everythingInBrowserStorage()).not.toContain('secret');
    expect(stored()).not.toHaveProperty('accessToken');
    expect(stored()).not.toHaveProperty('refreshToken');
  });

  it('clearAuth resets to initial state', () => {
    signIn();
    act(() => {
      useAuthStore.getState().clearAuth();
    });

    const state = useAuthStore.getState();
    expect(state.accessToken).toBeNull();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
  });

  it('setUser updates only the user', () => {
    signIn();
    act(() => {
      useAuthStore.getState().setUser({ ...mockUser, username: 'updated-user' });
    });

    expect(useAuthStore.getState().user?.username).toBe('updated-user');
    expect(useAuthStore.getState().accessToken).toBe('access-123');
  });

  it('setAccessToken updates only the token', () => {
    signIn('old-access');
    act(() => {
      useAuthStore.getState().setAccessToken('new-access', useAuthStore.getState().signedInAt);
    });

    expect(useAuthStore.getState().accessToken).toBe('new-access');
    expect(useAuthStore.getState().user).toEqual(mockUser);
  });

  it('marks every sign-in apart from the one before it', () => {
    vi.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(2000);
    signIn();
    const first = useAuthStore.getState().signedInAt;
    signIn();

    expect(first).toBe(1000);
    expect(useAuthStore.getState().signedInAt).toBe(2000);
    vi.restoreAllMocks();
  });
});

// Every tab shares localStorage. These are the multi-tab sign-out bugs of
// ADR-106, reproduced live on 2026-09-19, one test each.
describe('useAuthStore across tabs', () => {
  beforeEach(() => {
    act(() => {
      useAuthStore.getState().clearAuth();
    });
    signIn('tab-b-access');
    document.cookie = 'claw-auth-token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  });

  const otherLogin = {
    user: mockUser,
    isAuthenticated: true,
    persistent: true,
    signedInAt: 42,
  };

  it('never writes its stale copy over a login another tab made', () => {
    writeFromOtherTab(otherLogin);

    act(() => {
      useAuthStore.getState().setUser({ ...mockUser, username: 'refetched' });
    });

    expect(stored()).toMatchObject({ signedInAt: 42 });
    expect(useAuthStore.getState().user?.username).toBe('refetched');
    // The token in memory belongs to the older login: it is dropped, not reused.
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('follows another tab that signed out instead of resurrecting the session', () => {
    localStorage.removeItem(KEY);

    act(() => {
      useAuthStore.getState().setUser(mockUser);
    });

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(stored()).toMatchObject({ isAuthenticated: false });
  });

  it('does not bring a signed-out session back when a refresh lands late', () => {
    const { signedInAt } = useAuthStore.getState();
    localStorage.removeItem(KEY);

    act(() => {
      useAuthStore.getState().setAccessToken('late-access', signedInAt);
    });

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('drops a token asked for before another tab signed in again', () => {
    const { signedInAt } = useAuthStore.getState();
    writeFromOtherTab(otherLogin);

    act(() => {
      useAuthStore.getState().setAccessToken('for-the-old-login', signedInAt);
    });

    expect(useAuthStore.getState().signedInAt).toBe(42);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('keeps its own token when another tab only updated the account', async () => {
    const value = writeFromOtherTab({ ...stored(), user: { ...mockUser, username: 'renamed' } });

    await storageEvent(value);

    expect(useAuthStore.getState().user?.username).toBe('renamed');
    expect(useAuthStore.getState().accessToken).toBe('tab-b-access');
  });

  it('picks up a new sign-in from another tab and lets the cookie supply its token', async () => {
    await storageEvent(writeFromOtherTab(otherLogin));

    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().signedInAt).toBe(42);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('signs this tab out when another tab signs out', async () => {
    localStorage.removeItem(KEY);

    await storageEvent(null);

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('ignores a token another script plants in storage', async () => {
    await storageEvent(writeFromOtherTab({ ...stored(), accessToken: 'planted' }));

    expect(useAuthStore.getState().accessToken).toBe('tab-b-access');
  });

  // "Remember me" off: the marker cookie dies with the browser, and so does the session.
  it('ends a remember-me-off session when the browser was closed', async () => {
    writeFromOtherTab({ ...otherLogin, persistent: false });

    await act(async () => {
      await useAuthStore.persist.rehydrate();
    });

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('keeps a remember-me-off session while the browser stays open', async () => {
    document.cookie = 'claw-auth-token=1; path=/';
    writeFromOtherTab({ ...otherLogin, persistent: false });

    await act(async () => {
      await useAuthStore.persist.rehydrate();
    });

    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('keeps a remembered session after the browser was closed', async () => {
    writeFromOtherTab(otherLogin);

    await act(async () => {
      await useAuthStore.persist.rehydrate();
    });

    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(document.cookie).toContain('claw-auth-token=1');
  });
});

// ADR-279: whatever the old app left in storage is deleted on first load, and that signs the user out once.
describe('useAuthStore on first load after the tokens left storage', () => {
  const loadFresh = async (): Promise<typeof useAuthStore> => {
    vi.resetModules();
    const fresh = await import('@/stores/auth.store');
    return fresh.useAuthStore;
  };

  beforeEach(() => {
    localStorage.clear();
    document.cookie = 'claw-auth-token=1; path=/';
  });

  it('deletes stored tokens and starts signed out', async () => {
    writeFromOtherTab({
      accessToken: 'old-access-token',
      refreshToken: 'old-refresh-token',
      user: mockUser,
      isAuthenticated: true,
      persistent: true,
    });

    const store = await loadFresh();

    expect(everythingInBrowserStorage()).not.toContain('old-');
    expect(store.getState().isAuthenticated).toBe(false);
    expect(store.getState().accessToken).toBeNull();
  });

  it('keeps a session stored without tokens, so a reload does not sign out', async () => {
    writeFromOtherTab({ user: mockUser, isAuthenticated: true, persistent: true, signedInAt: 7 });

    const store = await loadFresh();

    expect(store.getState().isAuthenticated).toBe(true);
    expect(store.getState().signedInAt).toBe(7);
    expect(store.getState().accessToken).toBeNull();
  });
});
