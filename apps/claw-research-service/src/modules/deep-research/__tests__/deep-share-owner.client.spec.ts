import { httpRequest } from '@claw/shared-utilities';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../app/config/app.config';
import { DeepShareOwnerClient } from '../clients/deep-share-owner.client';

vi.mock('@claw/shared-utilities', () => ({ declaredHost: vi.fn(), httpRequest: vi.fn() }));

const answer = (data: unknown, status = 200): never =>
  ({ ok: status < 300, status, data }) as never;

describe('the owner check of a shared link', () => {
  vi.spyOn(AppConfig, 'get').mockReturnValue({
    AUTH_SERVICE_URL: 'http://auth-service:4001',
    INTER_SERVICE_AUTH_TOKEN: 'service-token',
  } as never);
  const client = new DeepShareOwnerClient();

  afterEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it('asks auth-service about one account with the service token', async () => {
    vi.mocked(httpRequest).mockResolvedValue(answer({ blocked: [] }));
    await expect(client.isBlocked('u1')).resolves.toBe(false);
    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://auth-service:4001/api/v1/internal/users/blocked',
        method: 'POST',
        headers: { Authorization: 'Service service-token' },
        body: { ids: ['u1'] },
        timeoutMs: 5000,
      }),
    );
  });

  it('says a listed account is blocked', async () => {
    vi.mocked(httpRequest).mockResolvedValue(answer({ blocked: ['u1'] }));
    await expect(client.isBlocked('u1')).resolves.toBe(true);
  });

  it.each([
    ['no answer', (): Promise<never> => Promise.reject(new Error('timeout'))],
    ['an error status', (): Promise<never> => Promise.resolve(answer({ blocked: [] }, 500))],
    ['an unreadable answer', (): Promise<never> => Promise.resolve(answer({}))],
  ])('refuses with a 503 on %s, never as allowed', async (_name, reply) => {
    vi.mocked(httpRequest).mockImplementation(reply);
    await expect(client.isBlocked('u1')).rejects.toMatchObject({ status: 503 });
  });
});
