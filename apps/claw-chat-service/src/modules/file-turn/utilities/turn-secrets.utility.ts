import {
  FileAction,
  type FileIntent,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { ARCHIVE_SECRET_PREFIX } from '../../chat-messages/constants/archive-turn.constants';
import { PasswordPurpose } from '../../chat-messages/enums/password-purpose.enum';
import { answersPasswordQuestion } from '../../chat-messages/utilities/archive-history.utility';
import {
  maskPasswords,
  readPasswords,
} from '../../chat-messages/utilities/archive-password.utility';
import { routedSecrets } from '../../chat-messages/utilities/attachment-only-turn.utility';
import {
  asksForLock,
  passwordPurposes,
  talksOfLocking,
} from '../../chat-messages/utilities/password-purpose.utility';
import { FILE_TRANSFORM_ACTIONS } from '../constants/file-turn.constants';
import { EVERY_SECRET_REF, LOCKABLE_FORMATS } from '../constants/turn-secrets.constants';
import type { SettledRequest, TurnSecrets } from '../types/turn-secrets.types';
import { lastAnswer } from './file-turn-state.utility';

/**
 * Routing's reading made sure about passwords. A value the user wants to read in the file is put
 * back as written; one that locks the file stays masked, and when routing missed the lock it is
 * added: a file asked for with a password is never made without one.
 */
export function settlePasswords(
  latest: ChatMessage,
  intent: FileIntent,
  hasStoredSource: boolean,
  sourceMayBeLocked = hasStoredSource,
): SettledRequest {
  const { content } = latest;
  const values = routedSecrets(content, latest.metadata);
  const purposes = passwordPurposes(content);
  const locks = intent.ops.some((op) => op.type === FileOpType.PASSWORD);
  // With no file, no lock and no such operation there is nothing the value could open or close.
  const isContent =
    !locks &&
    !hasStoredSource &&
    !talksOfLocking(content) &&
    !answersPasswordQuestion(latest.metadata);
  const isPrinted = (value: string): boolean => {
    const purpose = purposes.get(value) ?? PasswordPurpose.UNSURE;
    return purpose === PasswordPurpose.PRINTED || (purpose === PasswordPurpose.UNSURE && isContent);
  };
  const known = secretsOf(latest);
  const clearSecrets = new Set([...known.clearSecrets].filter((value) => !isPrinted(value)));
  const printedRefs = new Set(
    [...known.secrets].flatMap(([ref, value]) => (isPrinted(value) ? [ref] : [])),
  );
  const ops = intent.ops
    .filter(
      (op) =>
        op.type !== FileOpType.PASSWORD ||
        !printedRefs.has(op.passwordRef) ||
        talksOfLocking(content),
    )
    .map((op) => withPrintedWords(op, known));
  const missed = locks || !makesAFile(intent) ? null : missedLock(known, clearSecrets, purposes);
  // "pdf with password X" of a Word file: X can only be for the PDF. Of a locked PDF it may open it.
  const takesALock = intent.outputFormats.some((format) => LOCKABLE_FORMATS.has(format));
  const isMeant = asksForLock(content) || !hasStoredSource || (!sourceMayBeLocked && takesALock);
  return {
    secrets: known.secrets,
    clearSecrets,
    // Its place in the list is its number, so a value left as written keeps an empty place.
    words: maskPasswords(
      content,
      values.map((value) => (isPrinted(value) ? '' : value)),
    ),
    ops: missed !== null && isMeant ? [...ops, missed] : ops,
  };
}

/** The passwords of a message, numbered as routing read them. */
export function secretsOf(message: ChatMessage): TurnSecrets {
  const values = routedSecrets(message.content, message.metadata);
  return {
    secrets: new Map(
      values.map((value, index) => [`${ARCHIVE_SECRET_PREFIX}${String(index + 1)}`, value]),
    ),
    clearSecrets: new Set(
      readPasswords(message.content, answersPasswordQuestion(message.metadata)).clear,
    ),
  };
}

/**
 * The passwords of a request that waited for an answer. They are never stored with the question, so
 * they are read again from the message that gave them.
 */
export function earlierSecrets(messages: readonly ChatMessage[], request: string): TurnSecrets {
  const none = { secrets: new Map<string, string>(), clearSecrets: new Set<string>() };
  const answer = lastAnswer(messages);
  return answer === undefined || request.search(EVERY_SECRET_REF) === -1
    ? none
    : (messages
        .slice(0, messages.lastIndexOf(answer))
        .filter((message) => message.role === MessageRole.USER && isPartOf(message, request))
        .map((message) => secretsOf(message))
        .reverse()
        .find(({ secrets }) => secrets.size > 0) ?? none);
}

/** Do the words around the passwords stand in the request? A bare password someone answered does not. */
function isPartOf({ content, metadata }: ChatMessage, request: string): boolean {
  const words = maskPasswords(content, routedSecrets(content, metadata))
    .split(EVERY_SECRET_REF)
    .map((part) => part.trim())
    .filter((part) => part !== '');
  return words.length > 0 && words.every((part) => request.includes(part));
}

function makesAFile({ action }: FileIntent): boolean {
  return action === FileAction.CREATE || FILE_TRANSFORM_ACTIONS.has(action);
}

/** Words drawn on every page are read by whoever opens the file, so they are printed as written. */
function withPrintedWords(op: FileOp, { secrets }: TurnSecrets): FileOp {
  return op.type === FileOpType.WATERMARK
    ? { ...op, text: op.text.replaceAll(EVERY_SECRET_REF, (ref) => secrets.get(ref) ?? ref) }
    : op;
}

function missedLock(
  { secrets }: TurnSecrets,
  clear: ReadonlySet<string>,
  purposes: ReadonlyMap<string, PasswordPurpose>,
): FileOp | null {
  const found = [...secrets].find(
    ([, value]) => clear.has(value) && purposes.get(value) === PasswordPurpose.LOCK,
  );
  return found === undefined
    ? null
    : { type: FileOpType.PASSWORD, mode: FilePasswordMode.ADD, passwordRef: found[0] };
}
