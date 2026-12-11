import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginOAuthTargetKind } from '@/enums/plugin-oauth-target-kind.enum';
import { apiClient } from '@/services/shared/api-client';

import { pluginOAuthRepository } from '../plugin-oauth.repository';

vi.mock('@/services/shared/api-client', () => ({ apiClient: { post: vi.fn() } }));

const view = { authorizeUrl: 'https://login.example.com/authorize', expiresAt: 'x' };

describe('pluginOAuthRepository.start', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.post).mockResolvedValue({ data: view, status: 200 });
  });

  it.each([
    [PluginOAuthTargetKind.Install, '/plugins/installs/a%2Fb/oauth/start'],
    [PluginOAuthTargetKind.Server, '/plugins/servers/a%2Fb/oauth/start'],
  ])('starts a %s sign-in with credentials, so the state cookie is kept', async (kind, path) => {
    await expect(pluginOAuthRepository.start({ kind, id: 'a/b' })).resolves.toEqual(view);
    expect(apiClient.post).toHaveBeenCalledWith(path, {}, { withCredentials: true });
  });
});
