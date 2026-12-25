import { ApiClientError } from '@/services/shared/api-client';
import type { CreateAdminRefundRequest } from '@/types';

export function toRefundAttemptKey(input: CreateAdminRefundRequest): string {
  return JSON.stringify([input.paymentTransactionId, input.amountMinor, input.reason]);
}

// invariant(protocol): from 500 up, or with no answer at all, the refund may have happened.
export function isAnswerLost(error: unknown): boolean {
  return !(error instanceof ApiClientError) || error.status === 0 || error.status >= 500;
}
