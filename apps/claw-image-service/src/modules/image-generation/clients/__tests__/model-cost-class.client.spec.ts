import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelCostClass } from '@claw/shared-types';

import { httpGet } from '../../../../common/utilities';
import { ModelCostClassClient } from '../model-cost-class.client';

vi.mock('../../../../common/utilities', () => ({
  httpGet: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service token',
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ ROUTING_SERVICE_URL: 'http://routing-service:4004' }) },
}));

describe('ModelCostClassClient', () => {
  const client = new ModelCostClassClient();
  const answer = vi.mocked(httpGet);

  beforeEach(() => {
    answer.mockReset();
  });

  it('asks routing with the service token, the model id escaped', async () => {
    answer.mockResolvedValue({ costClass: ModelCostClass.STANDARD, isPriced: true });

    expect(await client.getCostClass('GEMINI', 'a/../b')).toBe(ModelCostClass.STANDARD);
    expect(answer).toHaveBeenCalledWith(
      'http://routing-service:4004/api/v1/internal/router-models/costs/GEMINI/a%2F..%2Fb',
      { headers: { Authorization: 'Service token' } },
    );
  });

  it.each([
    ['an unpriced model', { costClass: ModelCostClass.FREE, isPriced: false }],
    ['an answer it cannot read', { hello: 1 }],
  ])('has no class for %s', async (_name, data) => {
    answer.mockResolvedValue(data);

    expect(await client.getCostClass('GEMINI', 'm')).toBeNull();
  });

  it('has no class while routing is away', async () => {
    answer.mockRejectedValue(new Error('down'));

    expect(await client.getCostClass('GEMINI', 'm')).toBeNull();
  });
});
