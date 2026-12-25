// An account chat refuses because its trial is over starts no new Deep research.

import { HttpStatus } from '@nestjs/common';
import { EntitlementsRequestError } from '@claw/shared-entitlements';

import { DeepResearchFactsService } from '../services/deep-research-facts.service';

function factsFor(answer: () => Promise<unknown>) {
  return new DeepResearchFactsService({ getEntitlements: vi.fn(answer) } as never);
}

describe('Deep research after a trial is over', () => {
  it('refuses with the code chat gives', async () => {
    const facts = factsFor(() =>
      Promise.reject(new EntitlementsRequestError(HttpStatus.FORBIDDEN, 'PLAN_TRIAL_EXPIRED')),
    );
    await expect(facts.assertTrialLive('u1')).rejects.toMatchObject({
      code: 'PLAN_TRIAL_EXPIRED',
      status: HttpStatus.FORBIDDEN,
    });
  });

  it('answers 503 when the account service cannot be asked', async () => {
    const facts = factsFor(() => Promise.reject(new Error('down')));
    await expect(facts.assertTrialLive('u1')).rejects.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
    });
  });

  it('lets a live account through', async () => {
    await expect(
      factsFor(() => Promise.resolve({})).assertTrialLive('u1'),
    ).resolves.toBeUndefined();
  });
});
