import { ServiceUnavailableException } from '@nestjs/common';
import type { UserEntitlements } from '@claw/shared-entitlements';
import {
  FeatureAccessState,
  Permission,
  PlanModelAccessMode,
  ProductFeature,
} from '@claw/shared-types';

import { accessFor } from '../../../generation-access/__tests__/access.fixture';
import { RecommendedTeamService } from '../recommended-team.service';

const entitlements = {
  userId: 'owner-1',
  isAdmin: false,
  permissions: [Permission.THREAD_GENERATION_USE],
  featureAccess: { [ProductFeature.THREAD_GENERATION]: FeatureAccessState.ENABLED },
  modelAccessMode: PlanModelAccessMode.ALLOW_ALL,
  allowedModels: [],
  plan: { name: 'Free', slug: 'free' },
} as unknown as UserEntitlements;

function setup() {
  const adapter = { getEntitlements: vi.fn().mockResolvedValue(entitlements) };
  const catalog = {
    listModels: vi
      .fn()
      .mockResolvedValue([
        { provider: 'GEMINI', model: 'flash', windowTokens: null, usageTier: 'LOW' },
      ]),
  };
  const service = new RecommendedTeamService(
    accessFor(adapter),
    catalog as never,
    { forPlan: vi.fn().mockResolvedValue(new Map()) } as never,
  );
  return { service, adapter, catalog };
}

describe('RecommendedTeamService', () => {
  afterEach(() => vi.useRealTimers());

  it('returns the plan name, the team and a status per model', async () => {
    const { service, adapter } = setup();

    const result = await service.get('owner-1');

    expect(result.planName).toBe('Free');
    expect(result.team?.judge.model).toBe('flash');
    expect(result.models).toEqual([{ provider: 'GEMINI', model: 'flash', status: 'AVAILABLE' }]);
    expect(result.excluded).toEqual([]);
    expect(adapter.getEntitlements).toHaveBeenCalledWith('owner-1', { enforceTrial: false });
  });

  it('caches the team per owner for 60 seconds, and reads access on every call', async () => {
    vi.useFakeTimers();
    const { service, adapter, catalog } = setup();

    await service.get('owner-1');
    await service.get('owner-1');
    expect(catalog.listModels).toHaveBeenCalledTimes(1);
    // Access is never cached: switching a role or plan off applies to the next request.
    expect(adapter.getEntitlements).toHaveBeenCalledTimes(2);

    await service.get('owner-2');
    expect(catalog.listModels).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(60_001);
    await service.get('owner-1');
    expect(catalog.listModels).toHaveBeenCalledTimes(3);
  });

  it('fails closed with 503 when the plan lookup fails, and caches nothing', async () => {
    const { service, adapter } = setup();
    adapter.getEntitlements.mockRejectedValueOnce(new Error('down'));

    await expect(service.get('owner-1')).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(service.get('owner-1')).resolves.toMatchObject({ planName: 'Free' });
  });

  it('propagates an unreadable catalog as the catalog client reports it', async () => {
    const { service, catalog } = setup();
    catalog.listModels.mockRejectedValueOnce(new ServiceUnavailableException('catalog'));

    await expect(service.get('owner-1')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
