import { describe, expect, it } from 'vitest';
import { BillingErrorCode } from '@claw/shared-types';

import { TranscriptionCreditRefusalCode } from '../../../../common/enums';
import { transcriptionCreditRefusalOf } from '../transcription-credit-refusal.utility';
import { transcriptionRefusal, transcriptionRefusalCode } from '../transcription-payg.utility';

const PLAN = BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED;

describe('transcription refused at the monthly plan limit', () => {
  const refusal = transcriptionRefusal(transcriptionRefusalCode(PLAN), PLAN);

  it('says the limit is reached and never "add credit" or "try again"', () => {
    expect(refusal.reason).toContain("reached this month's usage limit of your plan");
    expect(refusal.reason).not.toMatch(/add credit|try again|upload it again/iu);
  });

  it('keeps the billing code on the ingestion state, from an audio row or a video row', () => {
    expect(transcriptionCreditRefusalOf(refusal.reason, null)).toBe(PLAN);
    expect(transcriptionCreditRefusalOf(null, { media: { audioReason: refusal.reason } })).toBe(
      PLAN,
    );
  });

  it('leaves a plain credit refusal as it was', () => {
    const credit = transcriptionRefusal(
      transcriptionRefusalCode(BillingErrorCode.PAYG_CREDIT_EXHAUSTED),
      BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
    );
    expect(credit.reason).toContain('Add credit');
    expect(transcriptionCreditRefusalOf(credit.reason, null)).toBe(
      TranscriptionCreditRefusalCode.INSUFFICIENT_CREDIT,
    );
  });
});
