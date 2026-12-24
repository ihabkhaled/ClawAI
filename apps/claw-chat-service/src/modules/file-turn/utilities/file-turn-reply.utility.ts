import { FileErrorCode, LinkFileResultCode } from '@claw/shared-types';

import { DELIVERED_FILE_IDS_METADATA_KEY } from '../../chat-messages/constants/link-file.constants';
import type { LinkFileReply } from '../../chat-messages/types/link-file-turn.types';
import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import { linkReplyText } from '../../chat-messages/utilities/link-file-reply.utility';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import {
  FAILURE_CAP_WINDOW,
  FILE_TRANSFORM_METADATA_KEY,
  FILE_TURN_METADATA_KEY,
  FILE_TURN_MODEL,
  FILE_TURN_PROVIDER,
  LINK_REPLY_BY_ERROR,
  MODEL_REPLY_MAX_CHARS,
  REPLY_BY_ERROR,
  REPLY_BY_REASON,
  UNREACHABLE_LIMITS,
} from '../constants/file-turn.constants';
import type { FileTransformResult } from '../types/file-transform.types';
import type { FileTurnReplies, FileTurnReplyKey } from '../types/file-turn-reply.types';
import type { FilePending } from '../types/file-turn.types';

export function fileTurnText(
  key: FileTurnReplyKey,
  locale: ConfirmationLocale,
  values: Readonly<Record<string, string>> = {},
): string {
  const templates: FileTurnReplies = Reflect.get(FILE_TURN_REPLIES, locale);
  const given = new Map(Object.entries(values));
  return (Reflect.get(templates, key) as string).replaceAll(
    /\{(\w+)\}/gu,
    (whole, name: string) => given.get(name) ?? whole,
  );
}

/** An answer the platform wrote itself: no model, no tokens. */
export function fileTurnReply(
  content: string,
  startedAt: number,
  metadata: Record<string, unknown> = {},
): LinkFileReply {
  return {
    response: {
      content,
      provider: FILE_TURN_PROVIDER,
      model: FILE_TURN_MODEL,
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: Math.max(1, Date.now() - startedAt),
      usedFallback: false,
    },
    // Marks a platform notice, so it is never taken for an answer the user wants as a file.
    metadata: { [FILE_TURN_METADATA_KEY]: {}, ...metadata },
  };
}

/** One short question, with what has to be remembered to go on from its answer. */
export function questionReply(pending: FilePending, startedAt: number): LinkFileReply {
  return fileTurnReply(pending.question, startedAt, { [FILE_TURN_METADATA_KEY]: { pending } });
}

/** A limit as people read it: a length in seconds carries its unit, every other limit is a plain count. */
function limitAmount(limit: string, value: string | number, locale: ConfirmationLocale): string {
  const amount = Number(value);
  if (!limit.endsWith('Sec') || !Number.isFinite(amount)) {
    return String(value);
  }
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'second',
    unitDisplay: 'long',
  }).format(amount);
}

/** Why no file came out, in the user's language. A code nobody has words for says it failed. */
export function failureText(
  code: string,
  locale: ConfirmationLocale,
  params: Readonly<Record<string, string | number>> = {},
): string {
  if (code === FileErrorCode.PLAN_LIMIT && params['window'] === FAILURE_CAP_WINDOW) {
    return fileTurnText('failedTooOften', locale);
  }
  const { limit, got, max } = params;
  const isCount = typeof limit === 'string' && !/bytes$/iu.test(limit);
  if (code === FileErrorCode.LIMIT_EXCEEDED && isCount && got !== undefined && max !== undefined) {
    return fileTurnText('overLimit', locale, {
      got: limitAmount(limit, got, locale),
      max: limitAmount(limit, max, locale),
    });
  }
  if (code === FileErrorCode.LIMIT_EXCEEDED && UNREACHABLE_LIMITS.has(String(limit))) {
    return fileTurnText('cannotDo', locale);
  }
  const own = REPLY_BY_REASON.get(String(params['reason'])) ?? REPLY_BY_ERROR.get(code);
  return own === undefined
    ? linkReplyText(LINK_REPLY_BY_ERROR.get(code) ?? LinkFileResultCode.FAILED, locale)
    : fileTurnText(own, locale);
}

/**
 * The doubtful cells are said once, in the reply text (see `resultNotes`): the text is stored, so it stays after a
 * reload and in copies and exports, and it is in the chat's language. The card would only say them a second time.
 */
function withoutNumbersToCheck(result: FileTransformResult): FileTransformResult {
  const ocr = result.ok ? result.info?.ocr : undefined;
  if (!result.ok || result.info === undefined || ocr?.numbersToCheck === undefined) {
    return result;
  }
  const { numbersToCheck: _said, ...rest } = ocr;
  return { ...result, info: { ...result.info, ocr: rest } };
}

/** What was made and what was not, from the results alone, then the defaults taken. */
export function resultsReply(
  results: readonly FileTransformResult[],
  notes: readonly string[],
  locale: ConfirmationLocale,
  startedAt: number,
): LinkFileReply {
  const outputs = results.flatMap((result) => (result.ok ? result.outputs : []));
  const names = outputs.map((output) => output.filename).join(', ');
  const made =
    outputs.length > 1
      ? fileTurnText('doneMany', locale, { count: String(outputs.length), name: names })
      : fileTurnText('done', locale, { name: names });
  const missing = [
    ...new Set(results.flatMap((result) => (result.ok ? [] : [result.format.toUpperCase()]))),
  ];
  const reasons = [
    ...new Set(
      results.flatMap((result) =>
        result.ok ? [] : [failureText(result.errorCode, locale, result.errorParams)],
      ),
    ),
  ];
  // Beside a file that was made, the reply names the formats that were not and nothing more: a sentence that says
  // "no file was made" would contradict the file, and the card under the reply gives each format its own reason.
  const parts =
    outputs.length === 0
      ? reasons
      : [
          made,
          ...(missing.length === 0
            ? []
            : [fileTurnText('notMade', locale, { format: missing.join(', ') })]),
          ...notes,
        ];
  return fileTurnReply(parts.join(' '), startedAt, {
    [FILE_TRANSFORM_METADATA_KEY]: { results: results.map(withoutNumbersToCheck) },
    ...(outputs.length === 0
      ? {}
      : { [DELIVERED_FILE_IDS_METADATA_KEY]: outputs.map((output) => output.fileId) }),
  });
}

/** True when every format failed only because the file is locked. */
export function lockedCode(results: readonly FileTransformResult[]): FileErrorCode | null {
  const first = results.at(0);
  const locked =
    first?.ok === false &&
    (first.errorCode === FileErrorCode.PASSWORD_REQUIRED ||
      first.errorCode === FileErrorCode.WRONG_PASSWORD);
  return locked && results.every((result) => !result.ok) ? first.errorCode : null;
}

/** A model's own sentence, shown as plain text and never as a claim with a link in it. */
export function modelSentence(reply: string | undefined): string {
  return (reply ?? '').replaceAll(/\s+/gu, ' ').trim().slice(0, MODEL_REPLY_MAX_CHARS);
}
