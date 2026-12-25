// An account chat refuses because its trial is over starts nothing new in Live.

import { HttpStatus } from '@nestjs/common';
import { EntitlementsRequestError } from '@claw/shared-entitlements';
import { FeatureAccessState, Permission } from '@claw/shared-types';

import { LiveEntitlementsManager } from '../managers/live-entitlements.manager';
import { LiveAccessService } from '../services/live-access.service';

function setup(enforced: () => Promise<unknown>) {
  const answer = {
    isAdmin: false,
    permissions: [Permission.LIVE_USE],
    plan: { slug: 'free' },
    featureAccess: { LIVE_VIDEOS: FeatureAccessState.ENABLED },
  };
  const adapter = {
    getEntitlements: vi.fn((_userId: string, options?: { enforceTrial?: boolean }) =>
      options?.enforceTrial === false ? Promise.resolve(answer) : enforced(),
    ),
  };
  const config = { featureEnabled: true, killSwitch: false, plans: {}, defaultPlan: {} };
  const policies = { planPolicy: vi.fn(() => ({ freeSecondsPerMonth: 1800 })) };
  const service = new LiveAccessService(
    new LiveEntitlementsManager(adapter as never),
    policies as never,
  );
  return { service, policy: { version: 1, config } as never };
}

describe('Live new work after a trial is over', () => {
  it('refuses with the code chat gives', async () => {
    const { service, policy } = setup(() =>
      Promise.reject(new EntitlementsRequestError(HttpStatus.FORBIDDEN, 'PLAN_TRIAL_EXPIRED')),
    );
    await expect(service.requireNewWork('u1', policy)).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: { errorCode: 'PLAN_TRIAL_EXPIRED' },
    });
  });

  it('answers 503 when the account service cannot be asked', async () => {
    const { service, policy } = setup(() => Promise.reject(new Error('down')));
    await expect(service.requireNewWork('u1', policy)).rejects.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
    });
  });

  it('lets a live trial through', async () => {
    const { service, policy } = setup(() => Promise.resolve({}));
    await expect(service.requireNewWork('u1', policy)).resolves.toMatchObject({ planSlug: 'free' });
  });
});
