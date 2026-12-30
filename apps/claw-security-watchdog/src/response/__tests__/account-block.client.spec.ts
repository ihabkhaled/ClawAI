import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { blockAccountsAt, toAttackKind, unblockAccountsAt } from '../account-block.client';

const fetchMock = vi.fn();

describe('account block client', () => {
  beforeEach(() => {
    vi.stubEnv('AUTH_SERVICE_URL', 'http://auth-service:4001');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'test-token-value');
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('spells a detector kind the way auth-service accepts it', () => {
    expect(toAttackKind('attack-served')).toBe('ATTACK_SERVED');
  });

  it('asks for a 7 day block of the accounts seen in the last 30 days', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ blockedUserIds: ['u1'], accountIds: ['u1', 'u2'], markedDevices: 2 }),
      ),
    );

    await expect(blockAccountsAt('203.0.113.7', 'attack-served')).resolves.toEqual({
      blockedUserIds: ['u1'],
      accountIds: ['u1', 'u2'],
      markedDevices: 2,
    });
    const [url, init] = fetchMock.mock.calls[0] as [URL | string, RequestInit];
    expect(String(url)).toBe('http://auth-service:4001/api/v1/internal/abuse/attack-block');
    expect(JSON.parse(String(init.body))).toEqual({
      ip: '203.0.113.7',
      attackKind: 'ATTACK_SERVED',
      blockDays: 7,
      lookbackDays: 30,
    });
  });

  it('knows when an older auth-service did not name the accounts', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ blockedUserIds: ['u1'], markedDevices: 2 })),
    );
    expect((await blockAccountsAt('203.0.113.7', 'x')).accountIds).toBeNull();
  });

  it('asks to undo one block, for the admin who clicked', async () => {
    fetchMock.mockImplementation(async () =>
      Promise.resolve(new Response('{"unblockedUserIds":["u1"],"liftedDevices":2}')),
    );
    const request = {
      ip: '203.0.113.7',
      blockedAt: new Date('2026-12-30T10:00:00.000Z'),
      actorUserId: 'admin-1',
      accountIds: ['u1'],
    };
    await unblockAccountsAt(request);
    await unblockAccountsAt({ ...request, accountIds: null });
    const calls = fetchMock.mock.calls as [URL | string, RequestInit][];
    expect(String(calls[0]?.[0])).toBe(
      'http://auth-service:4001/api/v1/internal/abuse/attack-unblock',
    );
    expect(JSON.parse(String(calls[0]?.[1].body))).toEqual({
      ...request,
      blockedAt: '2026-12-30T10:00:00.000Z',
    });
    expect(JSON.parse(String(calls[1]?.[1].body))).not.toHaveProperty('accountIds');
  });

  it('throws when the undo is refused', async () => {
    fetchMock.mockResolvedValueOnce(new Response('no', { status: 500 }));
    await expect(
      unblockAccountsAt({
        ip: '203.0.113.7',
        blockedAt: new Date(),
        actorUserId: 'admin-1',
        accountIds: null,
      }),
    ).rejects.toThrow('500');
  });

  it('throws on a refusal and on an unknown answer', async () => {
    fetchMock.mockResolvedValueOnce(new Response('no', { status: 403 }));
    await expect(blockAccountsAt('203.0.113.7', 'x')).rejects.toThrow('403');
    fetchMock.mockResolvedValueOnce(new Response('{}'));
    await expect(blockAccountsAt('203.0.113.7', 'x')).rejects.toThrow('unknown shape');
  });
});
