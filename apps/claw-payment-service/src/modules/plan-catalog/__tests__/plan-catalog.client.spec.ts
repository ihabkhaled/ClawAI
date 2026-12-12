import { vi } from 'vitest';
import { httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { BillingException } from '../../../common/errors';
import type { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  createDefaultSettingsReader,
  createLoadedSettingsReader,
  storedRow,
} from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { PlanCatalogClient } from '../plan-catalog.client';

vi.mock('@claw/shared-utilities', async () => ({
  ...(await vi.importActual('@claw/shared-utilities')),
  httpRequest: vi.fn(),
}));

function buildRedis(): RedisService {
  return {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
  } as unknown as RedisService;
}

describe('PlanCatalogClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      AUTH_SERVICE_URL: 'https://auth.internal',
      INTER_SERVICE_AUTH_TOKEN: 'service-token-for-tests',
    } as ReturnType<typeof AppConfig.get>);
    vi.mocked(httpRequest).mockResolvedValue({ ok: true, status: 200, data: [] } as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('waits 5 seconds for auth-service by default, the old constant', async () => {
    const client = new PlanCatalogClient(buildRedis(), createDefaultSettingsReader());

    await client.listCatalog();

    expect(httpRequest).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 5_000 }));
  });

  it('waits for the timeout an admin stored', async () => {
    const settings = await createLoadedSettingsReader(async () => [
      storedRow('payment.planCatalogTimeoutMs', '12000'),
    ]);
    const client = new PlanCatalogClient(buildRedis(), settings);

    await client.listCatalog();

    expect(httpRequest).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 12_000 }));
  });

  it('keeps 5 seconds when the stored timeout is out of range, never a clamped value', async () => {
    const settings = await createLoadedSettingsReader(async () => [
      storedRow('payment.planCatalogTimeoutMs', '900000'),
    ]);
    const client = new PlanCatalogClient(buildRedis(), settings);

    await client.listCatalog();

    expect(httpRequest).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 5_000 }));
  });

  it('turns a failed read into a clean checkout failure', async () => {
    vi.mocked(httpRequest).mockRejectedValue(new Error('timeout'));
    const client = new PlanCatalogClient(buildRedis(), createDefaultSettingsReader());

    await expect(client.listCatalog()).rejects.toBeInstanceOf(BillingException);
  });
});
