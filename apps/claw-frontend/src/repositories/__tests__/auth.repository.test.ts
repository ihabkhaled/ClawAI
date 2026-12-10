import { beforeEach, describe, expect, it, vi } from 'vitest';

import { authRepository } from '@/repositories/auth/auth.repository';
import type { LoginResponse, UserProfile } from '@/types';

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPatch = vi.fn();
const mockDelete = vi.fn();

vi.mock('@/services/shared/api-client', () => ({
  apiClient: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    patch: (...args: unknown[]) => mockPatch(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));

const mockUser: UserProfile = {
  id: 'user-1',
  email: 'test@example.com',
  username: 'claw-admin',
  role: 'ADMIN' as UserProfile['role'],
  mustChangePassword: false,
  languagePreference: 'EN' as UserProfile['languagePreference'],
  appearancePreference: 'SYSTEM' as UserProfile['appearancePreference'],
};

describe('authRepository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ---------- login ----------

  describe('login', () => {
    it('posts to /auth/login with credentials and returns data', async () => {
      const loginResponse: LoginResponse = {
        tokens: { accessToken: 'access-1' },
        user: mockUser,
      };
      mockPost.mockResolvedValueOnce({ data: loginResponse, status: 200 });

      const result = await authRepository.login({
        email: 'test@example.com',
        password: 'pass123',
      });

      // The web app names itself, so its sessions are never counted as unknown. The header and
      // credentials let the server set the HttpOnly refresh cookie (ADR-279).
      expect(mockPost).toHaveBeenCalledWith(
        '/auth/login',
        { email: 'test@example.com', password: 'pass123', clientKind: 'WEB' },
        { headers: { 'X-Claw-Web-Session': '1' }, withCredentials: true },
      );
      expect(result).toEqual(loginResponse);
    });

    it('propagates errors from apiClient', async () => {
      mockPost.mockRejectedValueOnce(new Error('Network error'));

      await expect(authRepository.login({ email: 'a@b.com', password: 'x' })).rejects.toThrow(
        'Network error',
      );
    });
  });

  // ---------- logout ----------

  describe('logout', () => {
    it('posts to the cookie route with no body', async () => {
      mockPost.mockResolvedValueOnce({ data: undefined, status: 204 });

      await authRepository.logout();

      expect(mockPost).toHaveBeenCalledWith('/auth/web-session/logout', undefined, {
        headers: { 'X-Claw-Web-Session': '1' },
        withCredentials: true,
      });
    });
  });

  // ---------- me ----------

  describe('me', () => {
    it('gets /auth/me and returns user profile', async () => {
      mockGet.mockResolvedValueOnce({ data: mockUser, status: 200 });

      const result = await authRepository.me();

      expect(mockGet).toHaveBeenCalledWith('/auth/me');
      expect(result).toEqual(mockUser);
    });
  });

  it('updates the authenticated profile with current-password confirmation', async () => {
    mockPatch.mockResolvedValueOnce({ data: { ...mockUser, username: 'renamed' } });

    await authRepository.updateOwnProfile({
      username: 'renamed',
      currentPassword: 'CurrentPass1!',
    });

    expect(mockPatch).toHaveBeenCalledWith('/users/me', {
      username: 'renamed',
      currentPassword: 'CurrentPass1!',
    });
  });

  it('deletes the authenticated account with current-password confirmation', async () => {
    mockDelete.mockResolvedValueOnce({ data: undefined });

    await authRepository.deleteOwnAccount({ currentPassword: 'CurrentPass1!' });

    expect(mockDelete).toHaveBeenCalledWith('/users/me', {
      data: { currentPassword: 'CurrentPass1!' },
    });
  });
});
