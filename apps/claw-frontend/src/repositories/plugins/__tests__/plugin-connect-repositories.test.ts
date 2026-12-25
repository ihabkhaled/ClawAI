import { beforeEach, describe, expect, it, vi } from 'vitest';

import { pluginConnectRequestsRepository } from '@/repositories/plugins/plugin-connect-requests.repository';
import { pluginConnectionsRepository } from '@/repositories/plugins/plugin-connections.repository';
import { pluginOAuthAppsRepository } from '@/repositories/plugins/plugin-oauth-apps.repository';

const client = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}));
vi.mock('@/services/shared/api-client', () => ({
  apiClient: client,
  ApiClientError: class extends Error {},
}));

describe('platform connection repositories', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const call of Object.values(client)) {
      call.mockResolvedValue({ data: [] });
    }
  });

  it('asks for the open cards of one conversation, or of the user when there is none', async () => {
    await pluginConnectRequestsRepository.listPending('thread-1');
    expect(client.get).toHaveBeenCalledWith('/plugins/connect-requests', {
      conversationId: 'thread-1',
    });
    await pluginConnectRequestsRepository.listPending(null);
    expect(client.get).toHaveBeenLastCalledWith('/plugins/connect-requests', undefined);
  });

  it('asks the server for the card timings instead of keeping them in the browser', async () => {
    client.get.mockResolvedValue({ data: { pollFastMs: 2000 } });
    await expect(pluginConnectRequestsRepository.timing()).resolves.toEqual({ pollFastMs: 2000 });
    expect(client.get).toHaveBeenCalledWith('/plugins/connect-requests/timing');
  });

  it('sends only the choice, to the request id in the path', async () => {
    await pluginConnectRequestsRepository.decide('a/b', { choice: 'NOT_NOW' } as never);
    expect(client.post).toHaveBeenCalledWith('/plugins/connect-requests/a%2Fb/decision', {
      choice: 'NOT_NOW',
    });
  });

  it('never puts a user id in any connections call (the server reads it from the token)', async () => {
    await pluginConnectionsRepository.list();
    await pluginConnectionsRepository.setPermission('github', {
      toolName: 'x',
      permission: 'NEVER' as never,
    });
    await pluginConnectionsRepository.disconnect('github');
    expect(client.get).toHaveBeenCalledWith('/plugins/connections');
    expect(client.patch).toHaveBeenCalledWith('/plugins/connections/github/permissions', {
      toolName: 'x',
      permission: 'NEVER',
    });
    expect(client.delete).toHaveBeenCalledWith('/plugins/connections/github');
    expect(JSON.stringify(client.patch.mock.calls)).not.toMatch(/userId/u);
  });

  it('the admin calls use the admin paths and one bounded publish', async () => {
    await pluginOAuthAppsRepository.list();
    await pluginOAuthAppsRepository.remove('google');
    await pluginOAuthAppsRepository.publishReady(['github']);
    expect(client.get).toHaveBeenCalledWith('/plugins/admin/oauth-apps');
    expect(client.delete).toHaveBeenCalledWith('/plugins/admin/oauth-apps/google');
    expect(client.post).toHaveBeenCalledWith('/plugins/admin/curated/publish-ready', {
      slugs: ['github'],
    });
  });
});
