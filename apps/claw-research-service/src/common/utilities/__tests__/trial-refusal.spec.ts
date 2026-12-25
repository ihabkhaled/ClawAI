import { HttpStatus } from '@nestjs/common';
import { EntitlementsRequestError } from '@claw/shared-entitlements';
import { describe, expect, it, vi } from 'vitest';

import { ResearchAccessGuard } from '../../../modules/runtime-crawl/guards/research-access.guard';
import { ResearchUsageService } from '../../services/research-usage.service';
import { isAllowanceRefusal } from '../research-allowance.utility';

const ended = (): EntitlementsRequestError =>
  new EntitlementsRequestError(HttpStatus.FORBIDDEN, 'PLAN_TRIAL_EXPIRED');
const expected = {
  status: HttpStatus.FORBIDDEN,
  code: 'PLAN_TRIAL_EXPIRED',
  messageKey: 'Plan trial expired',
};
const unlocked = { isAdmin: false, plan: { featureGates: { allowResearchMode: true } } };

/** Auth as chat meets it: the enforcing read throws for an ended trial, the other one answers. */
const auth = () => ({
  getEntitlements: vi.fn((_userId: string, options?: { enforceTrial?: boolean }) =>
    options?.enforceTrial === false ? Promise.resolve(unlocked) : Promise.reject(ended()),
  ),
});
const request = (method: string) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ method, user: { id: 'u1' } }) }),
  }) as never;

describe('an ended trial', () => {
  it('refuses a new search, fetch or crawl with the code chat shows', async () => {
    const guard = new ResearchAccessGuard(auth() as never);
    await expect(guard.canActivate(request('POST'))).rejects.toMatchObject(expected);
  });

  it('still lets saved results be read', async () => {
    const guard = new ResearchAccessGuard(auth() as never);
    await expect(guard.canActivate(request('GET'))).resolves.toBe(true);
  });

  it('is not let through by the allowance hold, and counts as a plan refusal', async () => {
    const service = new ResearchUsageService({
      reserveFeatureUsage: vi.fn().mockRejectedValue(ended()),
    } as never);
    const refusal: unknown = await service
      .reserve('u1', 'WEB_SEARCH', 'r1')
      .catch((error: unknown) => error);
    expect(refusal).toMatchObject(expected);
    expect(isAllowanceRefusal(refusal)).toBe(true);
  });

  it('changes nothing when auth is simply away: the hold still lets the work run', async () => {
    const service = new ResearchUsageService({
      reserveFeatureUsage: vi.fn().mockRejectedValue(new Error('down')),
    } as never);
    await expect(service.reserve('u1', 'WEB_SEARCH', 'r1')).resolves.toBeNull();
  });
});
