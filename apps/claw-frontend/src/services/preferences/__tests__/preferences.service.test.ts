import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Permission, UserRole } from '@/enums';
import { preferencesService } from '@/services/preferences/preferences.service';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';

const updatePreferences = vi.fn();
vi.mock('@/repositories/preferences/preferences.repository', () => ({
  preferencesRepository: {
    updatePreferences: (...args: unknown[]) => updatePreferences(...args),
  },
}));

const profile = {
  id: 'u1',
  role: UserRole.USER,
  permissions: [Permission.FILES_USE],
  appearancePreference: 'SYSTEM',
} as unknown as UserProfile;

describe('preferencesService.updatePreferences', () => {
  beforeEach(() => {
    updatePreferences.mockReset();
    useAuthStore.getState().setAuth({
      accessToken: 'a',
      refreshToken: 'r',
      user: profile,
      persistent: true,
    });
  });

  // PATCH /users/me/preferences answers the safe user row, which carries no permissions. Storing it
  // as it came emptied the account's grants, and the route gate then refused every gated page.
  it('keeps the permissions the preferences answer does not carry', async () => {
    updatePreferences.mockResolvedValue({
      id: 'u1',
      role: UserRole.USER,
      appearancePreference: 'DARK',
    });

    await preferencesService.updatePreferences({});

    expect(useAuthStore.getState().user).toEqual({
      ...profile,
      appearancePreference: 'DARK',
    });
  });

  it('takes the permissions of an answer that does carry them', async () => {
    updatePreferences.mockResolvedValue({ id: 'u1', role: UserRole.USER, permissions: [] });

    await preferencesService.updatePreferences({});

    expect(useAuthStore.getState().user?.permissions).toEqual([]);
  });

  it('never carries one account’s permissions to another', async () => {
    updatePreferences.mockResolvedValue({ id: 'u2', role: UserRole.USER });

    await preferencesService.updatePreferences({});

    expect(useAuthStore.getState().user?.permissions).toBeUndefined();
  });
});
