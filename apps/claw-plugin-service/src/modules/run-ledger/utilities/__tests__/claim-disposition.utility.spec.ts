import { CallEffect } from '../../../../common/enums/call-effect.enum';
import { InvokeErrorCode } from '../../../../common/enums/invoke-error-code.enum';
import { InvokeOutcome } from '../../../../common/enums/invoke-outcome.enum';
import { dispositionOf, effectIsUnknown } from '../claim-disposition.utility';

describe('dispositionOf (finding N4)', () => {
  it('keeps an answered result, success or the platform own failure', () => {
    expect(dispositionOf(InvokeOutcome.OK, null)).toBe('KEEP');
    expect(dispositionOf(InvokeOutcome.ERROR, InvokeErrorCode.TOOL_FAILED)).toBe('KEEP');
  });

  it('keeps as UNKNOWN whatever may have been sent and not answered', () => {
    expect(dispositionOf(InvokeOutcome.TIMEOUT, InvokeErrorCode.TIMED_OUT)).toBe('KEEP_UNKNOWN');
    expect(dispositionOf(InvokeOutcome.ERROR, InvokeErrorCode.RESULT_TOO_LARGE)).toBe(
      'KEEP_UNKNOWN',
    );
    expect(dispositionOf(InvokeOutcome.ERROR, InvokeErrorCode.ABORTED)).toBe('KEEP_UNKNOWN');
    expect(dispositionOf(InvokeOutcome.ERROR, InvokeErrorCode.ADAPTER_FAILED)).toBe('KEEP_UNKNOWN');
    expect(
      dispositionOf(InvokeOutcome.ERROR, InvokeErrorCode.TOOL_FAILED, CallEffect.UNKNOWN),
    ).toBe('KEEP_UNKNOWN');
  });

  it('releases a call that surely never left, even when its code would read as unknown', () => {
    expect(dispositionOf(InvokeOutcome.BLOCKED, InvokeErrorCode.CREDENTIAL_UNREADABLE)).toBe(
      'RELEASE',
    );
    expect(
      dispositionOf(InvokeOutcome.ERROR, InvokeErrorCode.TOOL_FAILED, CallEffect.NOT_SENT),
    ).toBe('RELEASE');
    expect(
      dispositionOf(InvokeOutcome.TIMEOUT, InvokeErrorCode.TIMED_OUT, CallEffect.NOT_SENT),
    ).toBe('RELEASE');
  });

  it('effectIsUnknown agrees with the disposition', () => {
    expect(effectIsUnknown(InvokeOutcome.TIMEOUT, InvokeErrorCode.TIMED_OUT)).toBe(true);
    expect(effectIsUnknown(InvokeOutcome.ERROR, InvokeErrorCode.TOOL_FAILED)).toBe(false);
    expect(
      effectIsUnknown(InvokeOutcome.ERROR, InvokeErrorCode.TOOL_FAILED, CallEffect.NOT_SENT),
    ).toBe(false);
  });
});
