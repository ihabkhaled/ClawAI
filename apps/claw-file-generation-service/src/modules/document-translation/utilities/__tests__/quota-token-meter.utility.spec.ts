import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createQuotaTokenMeter } from '../quota-token-meter.utility';

const httpPost = vi.hoisted(() => vi.fn());

vi.mock('../../../../common/utilities', () => ({
  httpPost,
  buildInterServiceAuthHeader: () => 'Service x',
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ AUTH_SERVICE_URL: 'http://auth.test' }) },
}));

describe('the token meter keeps why auth refused (REQ-QUOTA-001)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('passes on that the money limit was the reason', async () => {
    httpPost.mockResolvedValue({ ok: false, providerCostReached: true });
    await expect(createQuotaTokenMeter().reserve('u1', 10, 'job-1')).resolves.toMatchObject({
      ok: false,
      providerCostReached: true,
    });
  });

  it('says nothing for an answer without it, as an older auth-service sends', async () => {
    httpPost.mockResolvedValue({ ok: false });
    const answer = await createQuotaTokenMeter().reserve('u1', 10, 'job-1');
    expect(answer).not.toHaveProperty('providerCostReached');
  });
});
