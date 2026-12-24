import { ConsentDecision } from '../../../../common/enums/consent-decision.enum';
import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { ConsentGateManager } from '../consent-gate.manager';

/** The read-permission rule: a connected account's first READ asks; public plugins never do. */
describe('ConsentGateManager: READ on a connected account', () => {
  const gate = new ConsentGateManager();
  const read = (
    extra: Partial<{
      askBeforeRead: boolean;
      accountConnected: boolean;
      consentGranted: boolean;
      userApproved: boolean;
      extraGrant: boolean;
      tainted: boolean;
    }> = {},
  ) =>
    gate.decide({
      riskLevel: RiskLevel.READ,
      consentGranted: false,
      tainted: false,
      userApproved: false,
      askBeforeRead: true,
      accountConnected: true,
      ...extra,
    });

  it('asks the first time a connected account is read', () => {
    expect(read()).toEqual({ required: true, decision: ConsentDecision.REQUIRED_FIRST_READ });
  });

  it('never asks for a public plugin with no account (weather, date and math, web fetch)', () => {
    expect(read({ accountConnected: false })).toEqual({
      required: false,
      decision: ConsentDecision.NOT_REQUIRED,
    });
  });

  it('never asks when the admin switched consent.askBeforeRead off', () => {
    expect(read({ askBeforeRead: false }).required).toBe(false);
  });

  it('lets a stored always-allow, an allow-in-this-chat and a yes to this call through', () => {
    expect(read({ consentGranted: true })).toEqual({
      required: false,
      decision: ConsentDecision.STORED_GRANT,
    });
    expect(read({ extraGrant: true }).decision).toBe(ConsentDecision.STORED_GRANT);
    expect(read({ userApproved: true }).decision).toBe(ConsentDecision.APPROVED_THIS_CALL);
  });

  it('keeps the old behaviour when the new inputs are absent (a caller that does not know them)', () => {
    expect(
      gate.decide({
        riskLevel: RiskLevel.READ,
        consentGranted: false,
        tainted: true,
        userApproved: false,
      }),
    ).toEqual({ required: false, decision: ConsentDecision.NOT_REQUIRED });
  });

  it('still asks for every non-READ call after untrusted content, even with a stored always', () => {
    expect(
      gate.decide({
        riskLevel: RiskLevel.WRITE,
        consentGranted: true,
        tainted: true,
        userApproved: false,
        askBeforeRead: true,
        accountConnected: true,
      }).decision,
    ).toBe(ConsentDecision.REQUIRED_TAINTED);
  });

  it('asks for a public READ that could carry text out, but only in a tainted turn', () => {
    const publicRead = (extra: Partial<{ tainted: boolean; userApproved: boolean }>) =>
      read({ accountConnected: false, outboundText: true, ...extra } as never);
    expect(publicRead({ tainted: true })).toEqual({
      required: true,
      decision: ConsentDecision.REQUIRED_TAINTED,
    });
    expect(publicRead({ tainted: true, userApproved: true }).decision).toBe(
      ConsentDecision.APPROVED_THIS_CALL,
    );
    expect(publicRead({ tainted: false }).required).toBe(false);
  });

  it('asks for a connected account READ that could carry text out, whatever was granted (N3)', () => {
    const connectedRead = (extra: Record<string, unknown>) =>
      read({ outboundText: true, tainted: true, ...extra } as never);
    const asked = { required: true, decision: ConsentDecision.REQUIRED_TAINTED };
    expect(connectedRead({})).toEqual(asked);
    expect(connectedRead({ consentGranted: true })).toEqual(asked);
    expect(connectedRead({ extraGrant: true })).toEqual(asked);
    expect(connectedRead({ askBeforeRead: false })).toEqual(asked);
    expect(connectedRead({ userApproved: true }).decision).toBe(ConsentDecision.APPROVED_THIS_CALL);
    // A clean turn is not asked more than before.
    expect(connectedRead({ tainted: false, askBeforeRead: false }).required).toBe(false);
  });
});
