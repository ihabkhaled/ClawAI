import {
  ARCHIVE_OPERATION_MAX_PASSWORDS,
  FILE_FORMAT_SAME,
  FileFormat,
  type FileOp,
  FileOpType,
  FilePasswordMode,
  resolveFileFormat,
} from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import { readUserPasswords } from '../../chat-messages/utilities/archive-history.utility';
import { saysSamePassword } from '../../chat-messages/utilities/archive-planner.utility';
import { withPlainDigits } from '../../chat-messages/utilities/archive-request.utility';
import type { FileTurn } from '../types/file-turn.types';
import type { SettledRequest } from '../types/turn-secrets.types';
import { LOCKABLE_FORMATS } from '../constants/turn-secrets.constants';
import { asciiDigits } from './answer-text.utility';
import { opsAskingPassword } from './password-answer.utility';

/**
 * The same request once for every password this chat already has, newest first, each tried on the
 * locked file. They are read again from the user's messages and never stored or shown to a model.
 */
export function withKnownPasswords(turn: FileTurn): FileTurn[] {
  const isOpening = turn.intent.ops.some(
    (op) => op.type === FileOpType.PASSWORD && op.mode === FilePasswordMode.REMOVE,
  );
  const ops = isOpening
    ? turn.intent.ops
    : opsAskingPassword(turn.intent.ops, FilePasswordMode.REMOVE);
  const opening = ops.find(
    (op) => op.type === FileOpType.PASSWORD && op.mode === FilePasswordMode.REMOVE,
  );
  if (opening?.type !== FileOpType.PASSWORD) {
    return [];
  }
  const { passwordRef } = opening;
  const tried = turn.secrets.get(passwordRef);
  // A password he gives for the new file is not one of the old file.
  const isSame = saysSamePassword(turn.latest.content);
  const isNew = new Set(
    turn.intent.ops.flatMap((op) =>
      op.type === FileOpType.PASSWORD && op.mode === FilePasswordMode.ADD && !isSame
        ? [turn.secrets.get(op.passwordRef)]
        : [],
    ),
  );
  const given = tried === undefined ? [] : withPlainDigits([tried]);
  const known = readUserPasswords(turn.messages)
    .reverse()
    .flatMap(({ hidden }) => withPlainDigits(hidden));
  return [...new Set([...given, ...known])]
    .filter((value) => !(isOpening && value === tried) && !isNew.has(value))
    .slice(0, ARCHIVE_OPERATION_MAX_PASSWORDS)
    .map((value) => ({
      ...turn,
      intent: {
        ...turn.intent,
        // He asked for a change, not for an open file: what can be locked is locked again.
        ops: !isOpening && staysPdf(turn) ? [...ops, lockAgain(passwordRef)] : ops,
      },
      secrets: new Map([...turn.secrets, [passwordRef, value]]),
      clearSecrets: new Set([...turn.clearSecrets, value]),
    }));
}

/** Opened for a change he asked for, and the new file has no lock: said, or he would not know. */
export function lostItsLock(asked: FileTurn, opened: FileTurn): boolean {
  const has = ({ intent }: FileTurn, mode: FilePasswordMode): boolean =>
    intent.ops.some((op) => op.type === FileOpType.PASSWORD && op.mode === mode);
  return !has(asked, FilePasswordMode.REMOVE) && !has(opened, FilePasswordMode.ADD);
}

function staysPdf({ intent, sources }: FileTurn): boolean {
  const hasOwnLock = intent.ops.some(
    (op) => op.type === FileOpType.PASSWORD && op.mode === FilePasswordMode.ADD,
  );
  const formats = intent.outputFormats.map((name) =>
    name === FILE_FORMAT_SAME ? sources[0]?.format : resolveFileFormat(name),
  );
  return (
    !hasOwnLock &&
    sources.every((ref) => ref.format === FileFormat.PDF) &&
    formats.every((format) => format === FileFormat.PDF)
  );
}

function lockAgain(passwordRef: string): FileOp {
  return { type: FileOpType.PASSWORD, mode: FilePasswordMode.ADD, passwordRef };
}

/** "lock this one with the same password": the last one this chat was surely given. */
export function withSamePassword(
  settled: SettledRequest,
  latest: ChatMessage,
  messages: readonly ChatMessage[],
  outputFormats: readonly string[],
): SettledRequest {
  if (!saysSamePassword(latest.content)) {
    return settled;
  }
  // A model that read no password at all: the words are his, and an open file is not what he asked.
  const isMissed =
    outputFormats.some((name) => LOCKABLE_FORMATS.has(name)) &&
    !settled.ops.some((op) => op.type === FileOpType.PASSWORD);
  const ops = isMissed ? opsAskingPassword(settled.ops, FilePasswordMode.ADD) : settled.ops;
  const lock = ops.find(
    (op) =>
      op.type === FileOpType.PASSWORD &&
      op.mode === FilePasswordMode.ADD &&
      !settled.secrets.has(op.passwordRef),
  );
  const typed = readUserPasswords(messages)
    .reverse()
    .flatMap(({ clear }) => clear)
    .at(0);
  // A ZIP takes only 0-9, and the same digits of another keyboard opened the file as 0-9 too.
  const isZip = outputFormats.includes(FileFormat.ZIP);
  const value = isZip && typed !== undefined ? asciiDigits(typed) : typed;
  return lock?.type !== FileOpType.PASSWORD || value === undefined
    ? { ...settled, ops }
    : {
        ...settled,
        ops,
        secrets: new Map([...settled.secrets, [lock.passwordRef, value]]),
        clearSecrets: new Set([...settled.clearSecrets, value]),
      };
}
