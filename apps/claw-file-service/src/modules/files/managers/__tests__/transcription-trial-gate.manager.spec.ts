// An account chat refuses because its trial is over starts no paid transcription.
// Everybody chat still serves (paying, Free inside the trial, bought credit, administrators)
// gets an ordinary entitlements answer and is let through.

import { HttpStatus } from '@nestjs/common';
import { EntitlementsRequestError } from '@claw/shared-entitlements';

import { TranscriptionTrialGateManager } from '../transcription-trial-gate.manager';

function gate(answer: () => Promise<unknown>) {
  const getEntitlements = vi.fn(answer);
  return {
    manager: new TranscriptionTrialGateManager({ getEntitlements } as never),
    getEntitlements,
  };
}

describe('TranscriptionTrialGateManager', () => {
  it.each([
    ['a paying plan', { plan: { slug: 'pro' } }],
    ['Free inside its trial', { plan: { slug: 'free', isTrial: true } }],
    ['bought credit', { plan: { slug: 'free' }, hasPaygCredit: true }],
    ['an administrator', { isAdmin: true, plan: null }],
  ])('lets %s through', async (_name, entitlements) => {
    const { manager, getEntitlements } = gate(() => Promise.resolve(entitlements));
    await expect(manager.refusalFor('u1')).resolves.toBeNull();
    // Enforced: the read chat uses, never `enforceTrial: false`.
    expect(getEntitlements).toHaveBeenCalledWith('u1', { creditPays: true });
  });

  it('refuses an ended trial with the code chat gives', async () => {
    const { manager } = gate(() =>
      Promise.reject(new EntitlementsRequestError(HttpStatus.FORBIDDEN, 'PLAN_TRIAL_EXPIRED')),
    );
    await expect(manager.refusalFor('u1')).resolves.toMatchObject({
      code: 'PLAN_TRIAL_EXPIRED',
      status: HttpStatus.FORBIDDEN,
      reasonCode: 'PLAN_TRIAL_EXPIRED',
    });
  });

  it('refuses with 503 when the account service cannot be asked, as chat does', async () => {
    const { manager } = gate(() => Promise.reject(new Error('down')));
    await expect(manager.refusalFor('u1')).resolves.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      reasonCode: 'CREDIT_CHECK_UNAVAILABLE',
    });
  });

  it('says credit pays, since every transcription it lets through is held at the reserve', async () => {
    const getEntitlements = vi.fn().mockResolvedValue({});
    const manager = new TranscriptionTrialGateManager({ getEntitlements } as never);

    await expect(manager.refusalFor('user-1')).resolves.toBeNull();

    expect(getEntitlements).toHaveBeenCalledWith('user-1', { creditPays: true });
  });

  it('asks without the credit read before a call that takes no hold', async () => {
    const { manager, getEntitlements } = gate(() =>
      Promise.reject(new EntitlementsRequestError(HttpStatus.FORBIDDEN, 'PLAN_TRIAL_EXPIRED')),
    );

    await expect(manager.unheldRefusalFor('u1')).resolves.toMatchObject({
      reasonCode: 'PLAN_TRIAL_EXPIRED',
    });
    expect(getEntitlements).toHaveBeenCalledWith('u1');
  });
});
