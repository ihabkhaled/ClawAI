import { preferencesRepository } from '@/repositories/preferences/preferences.repository';
import { useAuthStore } from '@/stores/auth.store';
import type { ChangePasswordRequest, UpdatePreferencesRequest, UserProfile } from '@/types';

export const preferencesService = {
  async updatePreferences(data: UpdatePreferencesRequest): Promise<UserProfile> {
    const updatedUser = await preferencesRepository.updatePreferences(data);
    // The answer is the stored user row: it has no permissions. Storing it as it came would empty
    // the account's grants, and the route gate would then refuse every gated page.
    const current = useAuthStore.getState().user;
    useAuthStore
      .getState()
      .setUser(current?.id === updatedUser.id ? { ...current, ...updatedUser } : updatedUser);
    return updatedUser;
  },

  async changePassword(data: ChangePasswordRequest): Promise<void> {
    await preferencesRepository.changePassword(data);
  },
};
