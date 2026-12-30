import { httpRequest } from '@claw/shared-utilities';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepReportRateClient } from '../clients/deep-report-rate.client';
import { DeepAdmissionLimitsService } from '../services/deep-admission-limits.service';
import { modelRates } from './deep-report-funding-fixture';

vi.mock('@claw/shared-utilities', () => ({
  httpRequest: vi.fn(),
  declaredHost: vi.fn(() => new Set(['routing:4004'])),
}));
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      ROUTING_SERVICE_URL: 'https://routing:4004',
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(40),
    }),
  },
}));

const http = vi.mocked(httpRequest);

describe('the prices a report is paid at', () => {
  const client = new DeepReportRateClient(new DeepAdmissionLimitsService());
  const answers = (data: unknown, status = 200): void => {
    http.mockResolvedValue({ ok: status < 400, status, data } as never);
  };

  beforeEach(() => http.mockReset());

  it("reads a model's own prices with the service token", async () => {
    answers({ ...modelRates(), isPriced: true, isFallbackRate: false, somethingNew: 1 });

    await expect(client.of('OPENROUTER', 'maker/writer 1')).resolves.toEqual(modelRates());
    expect(http).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://routing:4004/api/v1/internal/router-models/costs/OPENROUTER/maker%2Fwriter%201',
        headers: { Authorization: `Service ${'t'.repeat(40)}` },
      }),
    );
  });

  it.each([
    ['no price', { ...modelRates(), isPriced: false }, 200],
    ["another model's price", { ...modelRates(), isPriced: true, isFallbackRate: true }, 200],
    ['no answer price', { ...modelRates({ outputPerMillionMicroUsd: null }), isPriced: true }, 200],
    ['no row', {}, 404],
  ])('never pays for a model with %s', async (_name, data, status) => {
    answers(data, status);

    await expect(client.of('GEMINI', 'writer-1')).resolves.toBeNull();
  });

  it('never guesses while routing-service is out of reach', async () => {
    http.mockRejectedValue(new Error('refused'));
    await expect(client.of('GEMINI', 'writer-1')).rejects.toMatchObject({ status: 503 });
    answers({}, 500);
    await expect(client.of('GEMINI', 'writer-1')).rejects.toMatchObject({ status: 503 });
    answers({ isPriced: true });
    await expect(client.of('GEMINI', 'writer-1')).rejects.toMatchObject({ status: 503 });
  });
});
