import { fileTryEndVerdict, type FileTryRefund } from '@claw/shared-types';

import type { RefundingAccess } from '../../chat-messages/types/file-try-refund.types';
import { refundedText } from '../../chat-messages/utilities/file-try-refund-notice.utility';
import { FILE_STOPPED_REASON, FILE_TRANSFORM_METADATA_KEY } from '../constants/file-turn.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTurn, FileTurnOutcome } from '../types/file-turn.types';

function asRecord(value: unknown): object | null {
  return typeof value === 'object' && value !== null ? value : null;
}

function field(row: unknown, name: string): unknown {
  const record = asRecord(row);
  return record === null ? undefined : Reflect.get(record, name);
}

/**
 * True when a reply says that no file came out and every try that failed ended through our fault: the
 * results are on the card, none is ok, at least one carries a code of ours, and none was a Stop.
 * auth-service decides the money from its own records; this only decides whether to ask at all.
 */
export function endedWithoutFileByOurFault(outcome: FileTurnOutcome): boolean {
  if (outcome.kind !== FileTurnOutcomeKind.REPLY) {
    return false;
  }
  const results = field(
    Reflect.get(outcome.reply.metadata, FILE_TRANSFORM_METADATA_KEY),
    'results',
  );
  if (!Array.isArray(results) || results.length === 0) {
    return false;
  }
  const stopped = results.some(
    (row) => field(field(row, 'errorParams'), 'reason') === FILE_STOPPED_REASON,
  );
  return (
    !stopped &&
    results.every((row) => field(row, 'ok') === false) &&
    results.some((row) => fileTryEndVerdict(String(field(row, 'errorCode'))))
  );
}

/**
 * ADR-319: a file turn that ended with no file through our fault asks auth-service to give the tokens of
 * the try back, and the reply says so once it is recorded. Never throws; any other answer leaves the reply
 * as it is and the background job finishes the refund.
 */
export async function withRefundedOutcome(
  access: RefundingAccess,
  outcome: FileTurnOutcome,
  turn: Pick<FileTurn, 'userId' | 'locale' | 'reservation'>,
): Promise<FileTurnOutcome> {
  if (!endedWithoutFileByOurFault(outcome) || outcome.kind !== FileTurnOutcomeKind.REPLY) {
    return outcome;
  }
  let answer: FileTryRefund;
  try {
    answer = await access.refundFileTry(turn.userId, {
      userMessageId: turn.reservation.userMessageId,
      regenerateCounter: turn.reservation.regenerateCounter,
    });
  } catch {
    answer = { state: 'PENDING' };
  }
  const sentence = refundedText(turn.locale);
  const { response } = outcome.reply;
  if (answer.state !== 'REFUNDED' || response.content.includes(sentence)) {
    return outcome;
  }
  const content = `${response.content}\n\n${sentence}`;
  return { ...outcome, reply: { ...outcome.reply, response: { ...response, content } } };
}
