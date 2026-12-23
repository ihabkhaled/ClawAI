import type { FileTryRefund, FileTryTurn } from '@claw/shared-entitlements';

import { FILE_TRY_REFUNDED_TEXT } from '../constants/file-try-refund.constants';
import type { FailedWrite, RefundingAccess } from '../types/file-try-refund.types';
import type { ConfirmationLocale } from '../types/save-to-context.types';

/** What the reply says once, and only once the refund of the try is recorded (ADR-319). */
export function refundedText(locale: ConfirmationLocale): string {
  return Reflect.get(FILE_TRY_REFUNDED_TEXT, locale) as string;
}

/**
 * Asks for the refund of a try that ended in no file through our fault, and adds the sentence to the reply when
 * auth-service answers that it is recorded. Any other answer leaves the reply as it is: the background job finishes
 * the refund, and nothing is said that is not yet true. Never throws, so the user's turn never fails on it.
 */
export async function withRefundNotice(
  access: RefundingAccess,
  written: FailedWrite,
  context: { userId: string; locale: ConfirmationLocale },
  turn: FileTryTurn,
): Promise<FailedWrite> {
  let answer: FileTryRefund;
  try {
    answer = await access.refundFileTry(context.userId, {
      userMessageId: turn.userMessageId,
      regenerateCounter: turn.regenerateCounter,
    });
  } catch {
    answer = { state: 'PENDING' };
  }
  if (answer.state !== 'REFUNDED') {
    return written;
  }
  const { response } = written;
  return {
    ...written,
    response: { ...response, content: `${response.content}\n\n${refundedText(context.locale)}` },
  };
}
