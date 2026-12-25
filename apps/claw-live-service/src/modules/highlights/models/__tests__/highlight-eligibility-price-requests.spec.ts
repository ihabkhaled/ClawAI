import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightModelRateClient } from '../../billing/clients/highlight-model-rate.client';
import { HighlightCallPricingService } from '../../billing/services/highlight-call-pricing.service';
import { HighlightModelAdmissionManager } from '../managers/highlight-model-admission.manager';

const httpRequest = vi.hoisted(() => vi.fn());
vi.mock('@claw/shared-utilities', async (original) => ({ ...(await original()), httpRequest }));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      ROUTING_SERVICE_URL: 'http://routing.invalid',
      INTER_SERVICE_AUTH_TOKEN: 'made-up',
    }),
  },
}));

const catalog = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ provider: 'OPENAI', model: `made-up-${String(i)}` }));
const keys = async (picks: ReturnType<typeof catalog>) =>
  new Set(picks.map((pick) => `${pick.provider}\u0000${pick.model}`));

describe('judge list price requests', () => {
  beforeEach(() => {
    httpRequest.mockReset();
    httpRequest.mockResolvedValue({ ok: false, status: 503, data: null });
  });

  it.each([600, 3000])('asks routing for the prices of %i models in batches', async (count) => {
    const picks = catalog(count);
    const rates = new HighlightModelRateClient();
    const prime = vi.spyOn(rates, 'prime');
    const find = vi.spyOn(rates, 'find').mockResolvedValue({
      rates: { costClass: 'CHEAP' },
      isPriced: false,
      isFallbackRate: false,
    } as never);
    const exposed = { has: () => true } as unknown as Set<string>;
    const manager = new HighlightModelAdmissionManager(
      { getEntitlements: async () => ({ isAdmin: true }) } as never,
      { exposedKeys: async () => exposed, visionKeys: () => keys([]) } as never,
      new HighlightCallPricingService(rates),
    );

    await manager.admit('user', picks);

    expect(prime).toHaveBeenCalledTimes(1);
    expect(httpRequest).toHaveBeenCalledTimes(count / 200);
    expect(find).toHaveBeenCalledTimes(count);
  });
});
