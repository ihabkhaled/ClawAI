import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { blockAccountsAt, toAttackKind } from '../account-block.client';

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
      new Response(JSON.stringify({ blockedUserIds: ['u1'], markedDevices: 2 })),
    );

    await expect(blockAccountsAt('203.0.113.7', 'attack-served')).resolves.toEqual({
      blockedUserIds: ['u1'],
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

  it('throws on a refusal and on an unknown answer', async () => {
    fetchMock.mockResolvedValueOnce(new Response('no', { status: 403 }));
    await expect(blockAccountsAt('203.0.113.7', 'x')).rejects.toThrow('403');
    fetchMock.mockResolvedValueOnce(new Response('{}'));
    await expect(blockAccountsAt('203.0.113.7', 'x')).rejects.toThrow('unknown shape');
  });
});
