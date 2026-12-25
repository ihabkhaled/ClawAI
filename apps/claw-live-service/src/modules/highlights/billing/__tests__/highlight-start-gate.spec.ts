import { HttpStatus } from '@nestjs/common';
import { BillingErrorCode, HighlightErrorCode, PaygSurface } from '@claw/shared-types';

import { LiveStartGateManager } from '../../../billing/managers/live-start-gate.manager';
import { HighlightStartGateManager } from '../managers/highlight-start-gate.manager';

const refusal = (reason: string, code: BillingErrorCode) => ({ allowed: false, reason, code });
const meter = (answer: unknown) => ({ mayStart: vi.fn().mockResolvedValue(answer) });

describe('the start gates', () => {
  it('asks once, for the user and its own surface', async () => {
    const highlight = meter({ allowed: true });
    const live = meter({ allowed: true });
    await new HighlightStartGateManager(highlight as never).assertMayStart('u1');
    await new LiveStartGateManager(live as never).assertMayStart('u2');
    expect(highlight.mayStart.mock.calls).toEqual([
      [{ userId: 'u1', surface: PaygSurface.HIGHLIGHT_STUDIO }],
    ]);
    expect(live.mayStart.mock.calls).toEqual([
      [{ userId: 'u2', surface: PaygSurface.LIVE_INTELLIGENCE }],
    ]);
  });

  it('refuses at the money limit with 402 PROVIDER_COST_BUDGET_EXCEEDED', async () => {
    const full = meter(refusal('LIMIT_REACHED', BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED));
    const expected = {
      status: HttpStatus.PAYMENT_REQUIRED,
      response: { errorCode: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED },
    };
    await expect(
      new HighlightStartGateManager(full as never).assertMayStart('u1'),
    ).rejects.toMatchObject(expected);
    await expect(
      new LiveStartGateManager(full as never).assertMayStart('u1'),
    ).rejects.toMatchObject(expected);
  });

  it('asks a second time after a short slowness, and then starts', async () => {
    const slow = meter({ allowed: true });
    slow.mayStart.mockResolvedValueOnce(
      refusal('TRY_AGAIN', BillingErrorCode.PAYG_PRICING_UNAVAILABLE),
    );
    await new HighlightStartGateManager(slow as never).assertMayStart('u1');
    expect(slow.mayStart).toHaveBeenCalledTimes(2);
  });

  it('never asks again at the limit', async () => {
    const full = meter(refusal('LIMIT_REACHED', BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED));
    await expect(
      new LiveStartGateManager(full as never).assertMayStart('u1'),
    ).rejects.toBeDefined();
    expect(full.mayStart).toHaveBeenCalledTimes(1);
  });

  it('says "try again" when auth is away, after one retry', async () => {
    const away = meter(refusal('TRY_AGAIN', BillingErrorCode.PAYG_PRICING_UNAVAILABLE));
    await expect(
      new HighlightStartGateManager(away as never).assertMayStart('u1'),
    ).rejects.toMatchObject({ code: HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE });
    await expect(
      new LiveStartGateManager(away as never).assertMayStart('u1'),
    ).rejects.toMatchObject({ status: HttpStatus.SERVICE_UNAVAILABLE });
    expect(away.mayStart).toHaveBeenCalledTimes(4);
  });
});
