// An account chat refuses because its trial is over starts no new Highlight work.
// Something it scheduled earlier still goes out.

import { HttpStatus } from '@nestjs/common';
import { EntitlementsRequestError } from '@claw/shared-entitlements';
import { FeatureAccessState, Permission } from '@claw/shared-types';

import { HighlightAccessService } from '../services/highlight-access.service';

function setup() {
  const answer = {
    isAdmin: false,
    permissions: [Permission.HIGHLIGHTS_USE],
    plan: { slug: 'free' },
    featureAccess: { HIGHLIGHTS: FeatureAccessState.ENABLED },
  };
  const adapter = {
    getEntitlements: vi.fn((_userId: string, options?: { enforceTrial?: boolean }) =>
      options?.enforceTrial === false
        ? Promise.resolve(answer)
        : Promise.reject(new EntitlementsRequestError(HttpStatus.FORBIDDEN, 'PLAN_TRIAL_EXPIRED')),
    ),
  };
  const policy = {
    active: vi.fn().mockResolvedValue({ config: { featureEnabled: true, killSwitch: false } }),
    planPolicy: vi.fn(() => ({ enabled: true })),
  };
  return new HighlightAccessService(policy as never, adapter as never);
}

describe('Highlight new work after a trial is over', () => {
  it('refuses with the code chat gives', async () => {
    await expect(setup().requireNewWork('u1')).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: { errorCode: 'PLAN_TRIAL_EXPIRED' },
    });
  });

  it('keeps sending what was already scheduled', async () => {
    await expect(setup().requireNewWork('u1', { alreadyQueued: true })).resolves.toMatchObject({
      planSlug: 'free',
    });
  });
});
