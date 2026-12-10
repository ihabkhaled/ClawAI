import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';
import { clearAuthStorage, getAccessToken } from '@/utilities/api.utility';

const STORAGE_KEY = 'claw-auth-storage';
const user = { id: 'user-1', username: 'claw-admin' } as UserProfile;

function signIn(): void {
  useAuthStore.getState().setAuth({ accessToken: 'abc-123', user, persistent: true });
}

describe('api.utility', () => {
  beforeEach(() => {
    useAuthStore.getState().clearAuth();
    localStorage.clear();
  });

  afterEach(() => {
    useAuthStore.getState().clearAuth();
  });

  describe('getAccessToken', () => {
    it('returns the token held in memory', () => {
      signIn();
      expect(getAccessToken()).toBe('abc-123');
    });

    it('returns null when nobody is signed in', () => {
      expect(getAccessToken()).toBeNull();
    });

    it('never takes a token from storage', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { accessToken: 'planted' } }));
      expect(getAccessToken()).toBeNull();
    });
  });

  describe('clearAuthStorage', () => {
    it('forgets the token and removes the stored session', () => {
      signIn();

      clearAuthStorage();

      expect(getAccessToken()).toBeNull();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    });

    it('does not throw when nothing is stored', () => {
      expect(() => clearAuthStorage()).not.toThrow();
    });
  });
});
