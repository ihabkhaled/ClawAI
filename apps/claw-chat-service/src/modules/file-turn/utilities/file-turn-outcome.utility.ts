import type { FileFormat } from '@claw/shared-types';

import { FILE_GENERATION_PROVIDER } from '../../../common/constants';
import { DELIVERED_FILE_IDS_METADATA_KEY } from '../../chat-messages/constants/link-file.constants';
import type { ArchiveOperationResponse } from '../../chat-messages/types/archive-turn.types';
import type { LinkFileReply } from '../../chat-messages/types/link-file-turn.types';
import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import { buildArchiveReply } from '../../chat-messages/utilities/archive-reply.utility';
import { fileLimitResponse } from '../../chat-messages/utilities/file-format.utility';
import { linkReplyText } from '../../chat-messages/utilities/link-file-reply.utility';
import {
  FILE_DELETE_METADATA_KEY,
  FILE_STOPPED_REASON,
  FILE_TRANSFORM_METADATA_KEY,
} from '../constants/file-turn.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTurn, FileTurnOutcome } from '../types/file-turn.types';
import { fileTurnReply, fileTurnText } from './file-turn-reply.utility';

export function nothing(fileIds: string[]): FileTurnOutcome {
  return { kind: FileTurnOutcomeKind.NONE, fileIds };
}

export function reply(answer: LinkFileReply): FileTurnOutcome {
  return { kind: FileTurnOutcomeKind.REPLY, reply: answer };
}

/**
 * What a turn stopped by the user ends with: a file that was finished is kept, and so is the account
 * of files that were deleted. Anything else says that it was stopped.
 */
export function endedByStop(
  outcome: FileTurnOutcome,
  locale: ConfirmationLocale,
  startedAt: number,
): FileTurnOutcome {
  const kept =
    outcome.kind === FileTurnOutcomeKind.REPLY &&
    (outcome.reply.response.fileGenerationId !== undefined ||
      Object.hasOwn(outcome.reply.metadata, DELIVERED_FILE_IDS_METADATA_KEY) ||
      Object.hasOwn(outcome.reply.metadata, FILE_DELETE_METADATA_KEY));
  if (!kept) {
    return reply(fileTurnReply(fileTurnText('stopped', locale), startedAt));
  }
  // Beside a file that was finished, the reply says that the rest was stopped, so Stop is never a silence.
  return outcome.kind === FileTurnOutcomeKind.REPLY && leftUnmadeByStop(outcome.reply)
    ? reply(withNotes(outcome.reply, [fileTurnText('stoppedPart', locale)]))
    : outcome;
}

/** True when a format of the answer was not made because the user pressed Stop. */
function leftUnmadeByStop({ metadata }: LinkFileReply): boolean {
  const card: unknown = Reflect.get(metadata, FILE_TRANSFORM_METADATA_KEY);
  const results: unknown =
    typeof card === 'object' && card !== null ? Reflect.get(card, 'results') : [];
  return (
    Array.isArray(results) &&
    results.some((result: unknown) => {
      const params: unknown =
        typeof result === 'object' && result !== null ? Reflect.get(result, 'errorParams') : null;
      return (
        typeof params === 'object' &&
        params !== null &&
        Reflect.get(params, 'reason') === FILE_STOPPED_REASON
      );
    })
  );
}

export function withNotes(answer: LinkFileReply, notes: readonly string[]): LinkFileReply {
  const content = [answer.response.content, ...notes].join(' ');
  return { ...answer, response: { ...answer.response, content } };
}

/** The plan's allowance of file work without a model is used up: said by the chat's own limit card. */
export function limitReply(
  refusal: Parameters<typeof fileLimitResponse>[0],
  startedAt: number,
  locale: ConfirmationLocale = 'en',
): LinkFileReply {
  const response = fileLimitResponse(refusal, startedAt, false, 'FILE_TRANSFORM', locale);
  return { response, metadata: {} };
}

/** What opening an archive came to, in the archive step's own words. */
export function sayOpened(
  result: ArchiveOperationResponse,
  name: string,
  startedAt: number,
  locale: ConfirmationLocale = 'en',
): FileTurnOutcome {
  return reply(
    result.planLimit === undefined
      ? buildArchiveReply(result, name, Date.now() - startedAt, false, locale)
      : limitReply(result.planLimit, startedAt, locale),
  );
}

/** A file file-generation-service is laying out now, shown by its card. */
export function renderingReply(
  { locale, startedAt }: Pick<FileTurn, 'locale' | 'startedAt'>,
  name: string,
  format: FileFormat,
  fileGenerationId: string,
  notes: readonly string[],
): LinkFileReply {
  const text = linkReplyText('rendering', locale, { name, format: format.toUpperCase() });
  const made = fileTurnReply([text, ...notes].join(' '), startedAt);
  return {
    ...made,
    response: {
      ...made.response,
      provider: FILE_GENERATION_PROVIDER,
      model: 'auto',
      fileGenerationId,
    },
  };
}
