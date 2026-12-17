import { describe, expect, it, vi } from 'vitest';

import { isOnJobBudget, runOnJobBudget } from '../../utilities/deep-job-budget-scope.utility';
import { ResearchUsageService } from '../research-usage.service';

const allowed = { allowed: true, reservationId: 'hold-1' };

describe('a Deep research job spends its own budget, never the owner allowance', () => {
  const make = () => {
    const reserveFeatureUsage = vi.fn().mockResolvedValue(allowed);
    return {
      reserveFeatureUsage,
      service: new ResearchUsageService({ reserveFeatureUsage } as never),
    };
  };

  it('still holds the allowance for ordinary research, which is not in the job scope', async () => {
    const { service, reserveFeatureUsage } = make();

    await expect(service.reserve('user-1', 'WEB_SEARCH', 'r1')).resolves.toBe('hold-1');

    expect(reserveFeatureUsage).toHaveBeenCalledOnce();
  });

  it('holds nothing for the job owner inside the job scope, and has nothing to settle', async () => {
    const { service, reserveFeatureUsage } = make();

    const id = await runOnJobBudget('user-1', () => service.reserve('user-1', 'WEB_FETCH', 'r1'));

    expect(id).toBeNull();
    expect(reserveFeatureUsage).not.toHaveBeenCalled();
  });

  it('covers only the owner of the job: another user inside the scope is still metered', async () => {
    const { service, reserveFeatureUsage } = make();

    await runOnJobBudget('user-1', () => service.reserve('user-2', 'WEB_SEARCH', 'r1'));

    expect(reserveFeatureUsage).toHaveBeenCalledOnce();
  });

  it('ends with the scope: the same user is metered again right after the job call', async () => {
    const { service, reserveFeatureUsage } = make();
    await runOnJobBudget('user-1', () => service.reserve('user-1', 'WEB_SEARCH', 'r1'));

    await service.reserve('user-1', 'WEB_SEARCH', 'r2');

    expect(reserveFeatureUsage).toHaveBeenCalledOnce();
    expect(isOnJobBudget('user-1')).toBe(false);
  });

  it('does not leak between two jobs running side by side', async () => {
    const seen = await Promise.all([
      runOnJobBudget('a', async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return [isOnJobBudget('a'), isOnJobBudget('b')];
      }),
      runOnJobBudget('b', async () => [isOnJobBudget('a'), isOnJobBudget('b')]),
    ]);
    expect(seen).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it('still refuses an ordinary call the allowance refuses', async () => {
    const reserveFeatureUsage = vi
      .fn()
      .mockResolvedValue({ allowed: false, reason: 'LIMIT', used: 5, limit: 5, window: 'DAY' });
    const service = new ResearchUsageService({ reserveFeatureUsage } as never);

    await expect(service.reserve('user-1', 'WEB_SEARCH', 'r1')).rejects.toMatchObject({
      code: 'PLAN_FEATURE_DISABLED',
    });
  });
});
