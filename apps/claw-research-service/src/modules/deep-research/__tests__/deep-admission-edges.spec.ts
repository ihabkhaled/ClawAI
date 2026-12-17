import { ResearchJobStatus } from '../../../generated/prisma';
import { BusinessException } from '../../../common/errors/business.exception';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';
import { type AdmissionRig, makeAdmission, startRequest } from './deep-admission-harness';

describe('the edges of admission and settlement that touch money', () => {
  let t: AdmissionRig;

  beforeEach(() => {
    t = makeAdmission();
    t.allowance.state.used = 5;
  });

  it('does not start when the price the person saw cannot be checked, and holds nothing', async () => {
    t.allowance.failSnapshot = true;
    const request = startRequest({ confirmedPaid: true, confirmedPriceMicroUsd: 1_000_000 });

    const error = await t.service.start(request).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BusinessException);
    expect((error as BusinessException).getStatus()).toBe(503);
    expect(t.allowance.admitCalls).toHaveLength(0);
    expect(t.allowance.holds).toBe(0);
  });

  it('leaves the row for the sweep when the price moved and the give-back could not reach auth-service', async () => {
    t.allowance.state.priceMicroUsd = 2_000_000;
    t.allowance.afterHold = async () => {
      t.allowance.settle.mockRejectedValueOnce(new DeepAllowanceUnavailableError('no answer'));
    };
    const request = startRequest({ confirmedPaid: true, confirmedPriceMicroUsd: 1_000_000 });
    t.allowance.allowance.mockResolvedValueOnce({
      ...(await t.allowance.allowance()),
      priceMicroUsd: 1_000_000,
    });

    const error = await t.service.start(request).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BusinessException);
    expect((error as BusinessException).code).toBe('DEEP_RESEARCH_CONSENT_REQUIRED');
    expect(t.store.all()).toHaveLength(1);
    expect(t.allowance.holds).toBe(1);

    await t.loop.releaseStarts(new Date(Date.now() + 10 * 60 * 1000));

    expect([...t.allowance.settlements.values()]).toEqual(['RELEASE']);
    expect(t.store.all()).toHaveLength(0);
  });

  it('answers true for a job that is gone, and settles a job once even if two rounds race', async () => {
    await expect(t.settlement.settle('missing')).resolves.toBe(true);

    t.allowance.state.used = 0;
    const view = await t.service.start(startRequest());
    t.store.end(view.id, { status: ResearchJobStatus.FAILED });

    const [first, second] = await Promise.all([
      t.settlement.settle(view.id),
      t.settlement.settle(view.id),
    ]);

    expect(first && second).toBe(true);
    expect(t.events.audit.mock.calls.filter(([, kind]) => kind === 'refund')).toHaveLength(1);
  });

  it('does not let an end-path failure escape: a lost job is skipped, a thrown error is logged', async () => {
    await expect(t.ends.ended('missing')).resolves.toBeUndefined();
    expect(t.events.finished).not.toHaveBeenCalled();

    t.allowance.state.used = 0;
    const view = await t.service.start(startRequest());
    t.store.end(view.id, { status: ResearchJobStatus.FAILED });
    t.events.finished.mockImplementationOnce(() => {
      throw new Error('bus down');
    });

    await expect(t.ends.ended(view.id)).resolves.toBeUndefined();
  });
});
