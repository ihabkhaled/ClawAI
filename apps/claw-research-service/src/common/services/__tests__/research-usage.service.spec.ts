import { vi } from 'vitest';
import { ResearchUsageService } from '../research-usage.service';

describe('ResearchUsageService', () => {
  it('lets research run when auth-service cannot be reached, with nothing to settle', async () => {
    const reserveFeatureUsage = vi.fn().mockRejectedValue(new Error('auth unavailable'));
    const service = new ResearchUsageService({ reserveFeatureUsage } as never);

    await expect(service.reserve('user-1', 'WEB_EXTRACT', 'request-1')).resolves.toBeNull();
    expect(reserveFeatureUsage).toHaveBeenCalledWith({
      userId: 'user-1',
      feature: 'WEB_EXTRACT',
      requestId: 'request-1',
    });
  });

  it('never turns delivered work into an error when settling fails', async () => {
    const settleFeatureUsage = vi.fn().mockRejectedValue(new Error('auth unavailable'));
    const service = new ResearchUsageService({ settleFeatureUsage } as never);

    await expect(service.settle('hold-1', 'CONSUME')).resolves.toBeUndefined();
    expect(settleFeatureUsage).toHaveBeenCalledWith('hold-1', 'CONSUME');
  });
});
