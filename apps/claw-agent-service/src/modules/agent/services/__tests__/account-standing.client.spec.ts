import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { httpRequest } from '@claw/shared-utilities';
import { useAgentTestConfig } from '../../../../common/testing/agent-test-env';
import { AccountStandingClient } from '../../clients/account-standing.client';

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
}));

const answer = vi.mocked(httpRequest);

describe('AccountStandingClient', () => {
  beforeAll(() => useAgentTestConfig());
  beforeEach(() => {
    answer.mockReset();
  });

  it('asks auth-service with the service token and keeps only the ids it asked about', async () => {
    answer.mockResolvedValue({ ok: true, status: 200, data: { blocked: ['b', 'someone-else'] } });

    await expect(new AccountStandingClient().findBlocked(['a', 'b'])).resolves.toEqual(['b']);
    expect(answer).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://auth-service:4001/api/v1/internal/users/blocked',
        body: { ids: ['a', 'b'] },
        headers: { Authorization: expect.stringMatching(/^Service /) as unknown as string },
      }),
    );
  });

  it.each([
    ['an error status', { ok: false, status: 404, data: {} }],
    ['a body without a list', { ok: true, status: 200, data: {} }],
  ])('says unknown, never "nobody is blocked", on %s', async (_name, response) => {
    answer.mockResolvedValue(response);

    await expect(new AccountStandingClient().findBlocked(['a'])).resolves.toBeNull();
  });

  it('says unknown when auth-service is unreachable', async () => {
    answer.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(new AccountStandingClient().findBlocked(['a'])).resolves.toBeNull();
  });
});
