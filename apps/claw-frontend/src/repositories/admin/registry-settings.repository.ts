import { REGISTRY_SETTINGS_API_BASES } from '@/constants/registry-settings.constants';
import { apiClient } from '@/services/shared/api-client';
import type {
  RegistrySettingHistoryEntry,
  RegistrySettingListResponse,
  RegistrySettingResetRequest,
  RegistrySettingUpdateRequest,
  RegistrySettingView,
} from '@/types/registry-settings.types';

const scopePath = (scope: string): string => {
  const base = REGISTRY_SETTINGS_API_BASES[scope];
  if (base === undefined) {
    throw new Error(`No settings registry for scope ${scope}`);
  }
  return base;
};
const keyPath = (scope: string, key: string): string =>
  `${scopePath(scope)}/${encodeURIComponent(key)}`;

/**
 * The generic settings API of one service (auth-service `admin/tunable-settings`, ADR-295). Reading is
 * ADMIN_SYSTEM_VIEW, writing ADMIN_SETTINGS_MANAGE; the server also checks a key's own permission, bounds
 * and version, so a screen is never the control.
 */
export const registrySettingsRepository = {
  async list(scope: string): Promise<RegistrySettingListResponse> {
    const response = await apiClient.get<RegistrySettingListResponse>(scopePath(scope));
    return response.data;
  },

  async update(
    scope: string,
    key: string,
    body: RegistrySettingUpdateRequest,
  ): Promise<RegistrySettingView> {
    const response = await apiClient.put<RegistrySettingView>(keyPath(scope, key), body);
    return response.data;
  },

  async reset(
    scope: string,
    key: string,
    body: RegistrySettingResetRequest,
  ): Promise<RegistrySettingView> {
    const response = await apiClient.delete<RegistrySettingView>(keyPath(scope, key), {
      data: body,
    });
    return response.data;
  },

  async history(scope: string, key: string): Promise<RegistrySettingHistoryEntry[]> {
    const response = await apiClient.get<RegistrySettingHistoryEntry[]>(
      `${keyPath(scope, key)}/history`,
    );
    return response.data;
  },
};
