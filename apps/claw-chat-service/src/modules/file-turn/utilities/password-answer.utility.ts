import { type FileIntent, type FileOp, FileOpType, FilePasswordMode } from '@claw/shared-types';

import {
  ARCHIVE_PASSWORD_REDACTION,
  ARCHIVE_SECRET_PREFIX,
} from '../../chat-messages/constants/archive-turn.constants';
import { redactArchivePasswords } from '../../chat-messages/utilities/archive-password.utility';
import { REQUEST_MIN_WORDS } from '../constants/turn-secrets.constants';
import type { FileTurn } from '../types/file-turn.types';
import type { PasswordOp } from '../types/turn-secrets.types';

/** A request of its own, not a password with a word or two around it. */
export function saysMoreThanAPassword(text: string): boolean {
  const words = redactArchivePasswords(text, true)
    .replaceAll(ARCHIVE_PASSWORD_REDACTION, ' ')
    .split(/\s+/u)
    .filter((word) => /\p{L}/u.test(word));
  return words.length >= REQUEST_MIN_WORDS;
}

/** The first lock or unlock whose password is not known yet, or not surely enough to set. */
export function passwordStillNeeded(turn: FileTurn): PasswordOp | undefined {
  return passwordOps(turn.intent).find(({ mode, passwordRef }) => {
    const value = turn.secrets.get(passwordRef);
    return value === undefined || (mode === FilePasswordMode.ADD && !turn.clearSecrets.has(value));
  });
}

/** The operation the open password question is about: the missing one, else the one that failed. */
export function askedPasswordOp(turn: FileTurn): PasswordOp | undefined {
  return (
    passwordStillNeeded(turn) ??
    passwordOps(turn.intent).find(({ mode }) => mode === FilePasswordMode.REMOVE)
  );
}

/** The operations with a lock or unlock whose password is about to be asked; the other mode stays. */
export function opsAskingPassword(ops: readonly FileOp[], mode: FilePasswordMode): FileOp[] {
  const others = ops.filter((op) => op.type !== FileOpType.PASSWORD || op.mode !== mode);
  const taken = new Set(
    others.flatMap((op) => (op.type === FileOpType.PASSWORD ? [op.passwordRef] : [])),
  );
  let number = 1;
  while (taken.has(`${ARCHIVE_SECRET_PREFIX}${String(number)}`)) {
    number += 1;
  }
  const asked: PasswordOp = {
    type: FileOpType.PASSWORD,
    mode,
    passwordRef: `${ARCHIVE_SECRET_PREFIX}${String(number)}`,
  };
  return mode === FilePasswordMode.ADD ? [...others, asked] : [asked, ...others];
}

function passwordOps({ ops }: FileIntent): PasswordOp[] {
  return ops.flatMap((op) => (op.type === FileOpType.PASSWORD ? [op] : []));
}
