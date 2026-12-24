import {
  ArchiveOutputFormat,
  type FileIntent,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { ArchiveTurnAction } from '../../../common/enums';
import { asciiDigits } from '../../file-turn/utilities/answer-text.utility';
import {
  ARCHIVE_FORMATS,
  ARCHIVE_NO_NEW_PASSWORD,
  ARCHIVE_UNLOCK_PATTERNS,
} from '../constants/archive-planner.constants';
import {
  ARCHIVE_REQUEST_METADATA_KEY,
  ARCHIVE_SECRET_PREFIX,
  ASKED_FOR_ARCHIVE_PASSWORD,
  ASKED_FOR_FORMAT,
  ASKED_FOR_NEW_PASSWORD,
} from '../constants/archive-turn.constants';
import type {
  ArchiveNewPassword,
  ArchiveOpenRequest,
  ArchivePlan,
  ArchiveTurnState,
} from '../types/archive-turn.types';
import { findClearPasswords } from './archive-password.utility';
import { namedFormatOf, saysSamePassword } from './archive-planner.utility';
import { routedSecrets } from './attachment-only-turn.utility';

/** The request the last reply interrupted with a question, or null. It never holds a password. */
export function openArchiveRequest(messages: readonly ChatMessage[]): ArchiveOpenRequest | null {
  const last = [...messages].reverse().find((message) => message.role === MessageRole.ASSISTANT);
  const { [ARCHIVE_REQUEST_METADATA_KEY]: stored } = (last?.metadata ?? {}) as {
    [ARCHIVE_REQUEST_METADATA_KEY]?: ArchiveOpenRequest;
  };
  return typeof stored?.fileId === 'string' ? stored : null;
}

/** What the reply that asks something keeps, so the answer goes on with the same request. */
export function openRequestMetadata(
  code: string,
  plan: ArchivePlan,
  { target, latest, passwords, openRequest }: ArchiveTurnState,
): Record<string, ArchiveOpenRequest> {
  const asks = [ASKED_FOR_ARCHIVE_PASSWORD, ASKED_FOR_NEW_PASSWORD, ASKED_FOR_FORMAT];
  if (!asks.some((codes) => codes.has(code))) {
    return {};
  }
  const { action, newPassword, format, windowsCompatible } = plan;
  const value = newPassword.kind === 'CANDIDATE' ? passwords.at(newPassword.index) : undefined;
  const index = value === undefined ? -1 : findClearPasswords(latest.content).indexOf(value);
  const given = index < 0 ? openRequest?.given : { messageId: latest.id, index };
  return {
    [ARCHIVE_REQUEST_METADATA_KEY]: {
      fileId: target.fileId,
      action,
      lock: newPassword.kind,
      ...(format === undefined ? {} : { format }),
      ...(windowsCompatible === true ? { windowsCompatible } : {}),
      ...(newPassword.kind === 'CANDIDATE' && given !== undefined ? { given } : {}),
    },
  };
}

/** The interrupted request again, its new password read from the message that gave it. */
export function resumedPlan(
  { action, format, windowsCompatible, lock, given }: ArchiveOpenRequest,
  earlier: readonly ChatMessage[],
  passwords: readonly string[],
): ArchivePlan {
  const message = earlier.find(({ id }) => id === given?.messageId);
  const value = findClearPasswords(message?.content ?? '').at(given?.index ?? 0);
  const index = value === undefined ? -1 : passwords.indexOf(value);
  const unknown: ArchiveNewPassword = { kind: 'UNSPECIFIED' };
  const candidate: ArchiveNewPassword = index < 0 ? unknown : { kind: 'CANDIDATE', index };
  return {
    action,
    newPassword: lock === 'CANDIDATE' ? candidate : { kind: lock },
    ...(format === undefined ? {} : { format }),
    ...(windowsCompatible === true ? { windowsCompatible } : {}),
  };
}

/** Routing's reading as a plan: what is done when the archive model has none. */
export function planOfReading(intent: FileIntent, turn: ArchiveTurnState): ArchivePlan {
  const format = intent.outputFormats
    .map((name) => ARCHIVE_FORMATS.get(name))
    .find((known) => known !== undefined);
  const newPassword = readNewPassword(intent, turn);
  const packs = intent.outputFormats.length > 0 || newPassword.kind !== 'NONE';
  return {
    action: packs ? ArchiveTurnAction.REPACKAGE : ArchiveTurnAction.EXTRACT,
    newPassword,
    ...(format === undefined ? {} : { format }),
  };
}

/**
 * A new archive as the chat left it: the lock stays unless he wants none, one routing read is never
 * dropped, and a 7z stays a 7z when no type is named.
 */
export function settlePackaging(
  plan: ArchivePlan,
  turn: ArchiveTurnState,
  intent: FileIntent | undefined,
): ArchivePlan {
  if (plan.action !== ArchiveTurnAction.REPACKAGE) {
    return plan;
  }
  const isSevenZip = /\.7z$/iu.test(turn.target.filename);
  const named = plan.format ?? namedFormatOf(turn.latest.content);
  const format = named ?? (isSevenZip ? ArchiveOutputFormat.SEVEN_ZIP : undefined);
  return {
    ...plan,
    newPassword: settledPassword(plan.newPassword, turn, intent),
    ...(format === undefined ? {} : { format }),
  };
}

function settledPassword(
  planned: ArchiveNewPassword,
  turn: ArchiveTurnState,
  intent: FileIntent | undefined,
): ArchiveNewPassword {
  if (planned.kind === 'REMOVED') {
    return ARCHIVE_NO_NEW_PASSWORD;
  }
  // "The same password" in his own words counts even when a model read only "lock it".
  const saysSame = saysSamePassword(turn.latest.content);
  if (planned.kind === 'SAME' || (planned.kind !== 'CANDIDATE' && saysSame)) {
    return turn.target.locked ? { kind: 'SAME' } : lastPassword(turn);
  }
  if (planned.kind !== 'NONE') {
    return planned;
  }
  const read = intent === undefined ? ARCHIVE_NO_NEW_PASSWORD : readNewPassword(intent, turn);
  if (read.kind !== 'NONE') {
    return read;
  }
  const { target, latest, latestPasswords } = turn;
  // A password written beside it opens the archive; alone, "remove" is about the lock.
  const removes =
    latestPasswords.length === 0 &&
    intent?.ops.some(
      (op) => op.type === FileOpType.PASSWORD && op.mode === FilePasswordMode.REMOVE,
    ) === true;
  const isOpened =
    removes || ARCHIVE_UNLOCK_PATTERNS.some((pattern) => pattern.test(latest.content));
  return isOpened || !target.delivered || !target.locked ? planned : { kind: 'SAME' };
}

/** "The same password" for a copy that is open by now: the last one he gave in this chat. */
function lastPassword({ passwords, clearPasswords }: ArchiveTurnState): ArchiveNewPassword {
  const [last] = clearPasswords;
  const index = last === undefined ? -1 : passwords.indexOf(asciiDigits(last));
  return index < 0 ? { kind: 'SAME' } : { kind: 'CANDIDATE', index };
}

function readNewPassword(
  { ops }: FileIntent,
  { latest, passwords }: ArchiveTurnState,
): ArchiveNewPassword {
  const lock = ops.find(
    (op) => op.type === FileOpType.PASSWORD && op.mode === FilePasswordMode.ADD,
  );
  if (lock?.type !== FileOpType.PASSWORD) {
    return ARCHIVE_NO_NEW_PASSWORD;
  }
  const number = Number(lock.passwordRef.slice(ARCHIVE_SECRET_PREFIX.length));
  const value = routedSecrets(latest.content, latest.metadata).at(number - 1);
  const index = value === undefined ? -1 : passwords.indexOf(value);
  return index < 0 ? { kind: 'UNSPECIFIED' } : { kind: 'CANDIDATE', index };
}

/** A password typed on an Arabic, Persian, Hindi or Thai keyboard, and the same one in 0-9. */
export function withPlainDigits(passwords: readonly string[]): string[] {
  return passwords.flatMap((password) => {
    const plain = asciiDigits(password);
    return plain === password ? [password] : [password, plain];
  });
}
