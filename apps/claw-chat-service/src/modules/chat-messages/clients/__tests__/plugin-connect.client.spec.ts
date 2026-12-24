import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import { PluginConnectState } from '../../enums/plugin-connect-state.enum';
import { PluginConnectClient } from '../plugin-connect.client';

const { httpRequest } = vi.hoisted(() => ({ httpRequest: vi.fn() }));

vi.mock('../../../../common/utilities', () => ({
  buildInterServiceAuthHeader: vi.fn(() => 'Service t'),
  httpRequest,
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ PLUGIN_SERVICE_URL: 'https://plugin-service:4021' }) },
}));

const REQUEST = '33333333-3333-4333-8333-333333333333';
const INSTALL = '11111111-1111-4111-8111-111111111111';
const view = (status: string, extra: Record<string, unknown> = {}) => ({
  id: REQUEST,
  slug: 'github',
  name: 'GitHub',
  iconKey: 'github',
  authKind: 'OAUTH',
  reason: 'NEEDS_ACCOUNT',
  status,
  expiresAt: '2026-12-23T20:00:00.000Z',
  options: { connect: true, notNow: true, neverSuggest: true },
  ...extra,
});
const createArgs = {
  userId: 'user-1',
  slug: 'github',
  conversationId: 'thread-1',
  surface: ChatSurface.COMPARE,
  messageId: 'msg-1',
};

describe('PluginConnectClient', () => {
  beforeEach(() => {
    httpRequest.mockReset();
  });

  it('asks for the candidate platforms with the service credential and the owner id', async () => {
    httpRequest.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        candidates: [
          { slug: 'github', name: 'GitHub', connected: true, installId: INSTALL },
          { slug: 'notion', name: 'Notion', connected: false },
        ],
        maxPerTurn: 3,
        requestTtlMs: 600_000,
      },
    });

    const out = await new PluginConnectClient().candidates({
      userId: 'user-1',
      conversationId: 't1',
    });

    expect(out.candidates.map((entry) => entry.slug)).toEqual(['github', 'notion']);
    expect(out.candidates[0]?.installId).toBe(INSTALL);
    expect(out.candidates[1]?.installId).toBeUndefined();
    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://plugin-service:4021/api/v1/internal/plugins/platforms/candidates',
        method: 'POST',
        headers: { Authorization: 'Service t' },
        body: { userId: 'user-1', conversationId: 't1' },
      }),
    );
  });

  it('throws when the list is not usable so the turn goes on without platforms', async () => {
    httpRequest.mockResolvedValue({ ok: false, status: 503, data: {} });
    await expect(new PluginConnectClient().candidates({ userId: 'user-1' })).rejects.toThrow();
    httpRequest.mockResolvedValue({ ok: true, status: 200, data: { candidates: [{ slug: 5 }] } });
    await expect(new PluginConnectClient().candidates({ userId: 'user-1' })).rejects.toThrow();
  });

  it('returns the card for a pending request, with the surface in lower case', async () => {
    httpRequest.mockResolvedValue({
      ok: true,
      status: 200,
      data: { state: 'PENDING', request: view('PENDING') },
    });

    const out = await new PluginConnectClient().create(createArgs);

    expect(out).toMatchObject({
      kind: 'CARD',
      card: { requestId: REQUEST, slug: 'github', reason: 'NEEDS_ACCOUNT' },
    });
    expect(httpRequest.mock.calls[0]?.[0].body).toMatchObject({
      surface: 'compare',
      userId: 'user-1',
    });
  });

  it('returns CONNECTED when the platform is already connected', async () => {
    httpRequest.mockResolvedValue({
      ok: true,
      status: 200,
      data: { state: 'CONNECTED', request: view('CONNECTED', { installId: INSTALL }) },
    });

    await expect(new PluginConnectClient().create(createArgs)).resolves.toEqual({
      kind: 'CONNECTED',
      installId: INSTALL,
    });
  });

  it.each([403, 404, 409])(
    'a %s on create means do not ask (decided no, plan, switch off)',
    async (status) => {
      httpRequest.mockResolvedValue({ ok: false, status, data: { errorCode: 'X' } });

      await expect(new PluginConnectClient().create(createArgs)).resolves.toEqual({
        kind: 'SKIPPED',
      });
    },
  );

  it('throws on a server error or a malformed card', async () => {
    httpRequest.mockResolvedValue({ ok: false, status: 500, data: {} });
    await expect(new PluginConnectClient().create(createArgs)).rejects.toThrow(
      'connect request failed',
    );
    httpRequest.mockResolvedValue({
      ok: true,
      status: 200,
      data: { state: 'PENDING', request: { id: 'x' } },
    });
    await expect(new PluginConnectClient().create(createArgs)).rejects.toThrow();
  });

  it('waits on the internal route and returns the state', async () => {
    httpRequest.mockResolvedValue({ ok: true, status: 200, data: view('DECLINED') });

    const out = await new PluginConnectClient().wait({
      userId: 'user-1',
      requestId: REQUEST,
      waitMs: 20_000,
    });

    expect(out.state).toBe(PluginConnectState.DECLINED);
    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: `https://plugin-service:4021/api/v1/internal/plugins/connect-requests/${REQUEST}/wait`,
        body: { userId: 'user-1', waitMs: 20_000 },
        headers: { Authorization: 'Service t' },
      }),
    );
  });

  it('wait throws when the answer is not usable', async () => {
    httpRequest.mockResolvedValue({ ok: false, status: 404, data: {} });
    await expect(
      new PluginConnectClient().wait({ userId: 'user-1', requestId: REQUEST, waitMs: 1 }),
    ).rejects.toThrow('connect wait failed');
  });
});
