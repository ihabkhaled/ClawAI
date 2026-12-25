import { describe, expect, it } from 'vitest';

import { ApiClientError } from '@/services/shared/api-client';
import { isAnswerLost, toRefundAttemptKey } from '@/utilities/refund-attempt.utility';

const input = {
  paymentTransactionId: 'tx-1',
  amountMinor: 500,
  reason: 'asked',
  idempotencyKey: 'first',
};

describe('refund attempt', () => {
  it('is the same attempt whatever key the form made', () => {
    expect(toRefundAttemptKey(input)).toBe(
      toRefundAttemptKey({ ...input, idempotencyKey: 'second' }),
    );
    expect(toRefundAttemptKey(input)).not.toBe(toRefundAttemptKey({ ...input, amountMinor: 501 }));
  });

  it('keeps the key only when the answer may have been lost', () => {
    expect(isAnswerLost(new TypeError('network'))).toBe(true);
    expect(isAnswerLost(new ApiClientError({ message: 'x', status: 504 }))).toBe(true);
    expect(isAnswerLost(new ApiClientError({ message: 'x', status: 400 }))).toBe(false);
  });
});
