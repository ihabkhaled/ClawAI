import { ArchiveOutputProtection } from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { ArchiveTurnAction } from '../../../common/enums';
import {
  ASKED_FOR_ARCHIVE_PASSWORD,
  ASKED_FOR_FORMAT,
  ASKED_FOR_NEW_PASSWORD,
  FILE_ACTIONS,
} from '../constants/archive-turn.constants';
import { ARCHIVE_QUESTION_PATTERN } from '../constants/archive-password.constants';
import { DELIVERED_FILE_IDS_METADATA_KEY } from '../constants/link-file.constants';
import { findClearPasswords } from './archive-password.utility';
import { fallbackArchivePlan, namedFormatOf, targetFormatOf } from './archive-planner.utility';
import type {
  ArchiveNewPassword,
  ArchivePlan,
  ArchiveTarget,
  ArchiveTurnState,
} from '../types/archive-turn.types';

/** True when the last reply asked for a password, so a one-word answer is one. */
export function askedForAPassword(previousResult: string | null): boolean {
  return (
    previousResult !== null &&
    (ASKED_FOR_ARCHIVE_PASSWORD.has(previousResult) || ASKED_FOR_NEW_PASSWORD.has(previousResult))
  );
}

/** Did the latest message hand over a password, rather than only hold a word worth trying? */
export function gavePassword({ latest, latestClear, latestPasswords }: ArchiveTurnState): boolean {
  return (
    latestClear.length > 0 ||
    (latestPasswords.length > 0 && !ARCHIVE_QUESTION_PATTERN.test(latest.content))
  );
}

/** Nothing to open, or only some entries are locked and no password was given: just read it. */
export function isReadAsItIs(
  { passwords }: Pick<ArchiveTurnState, 'passwords'>,
  { locked, delivered, ingestionStatus }: ArchiveTarget,
): boolean {
  // One made in this chat was never unpacked, so there is nothing of it to read yet.
  const isOpen = !locked && !delivered;
  return isOpen || (passwords.length === 0 && ingestionStatus === 'COMPLETED');
}

// A password written with "make a new zip" of an archive that needs none is for the new one.
export function withMessagePassword(turn: ArchiveTurnState, plan: ArchivePlan): ArchiveNewPassword {
  const forNewZip =
    plan.newPassword.kind === 'NONE' &&
    plan.action === ArchiveTurnAction.REPACKAGE &&
    !turn.target.locked &&
    turn.latestPasswords.length > 0;
  if (!forNewZip) {
    return plan.newPassword;
  }
  // One that is not clearly given is asked for; an open ZIP is never made in its place.
  return turn.latestClear.length > 0 ? { kind: 'CANDIDATE', index: 0 } : { kind: 'UNSPECIFIED' };
}

export function protectionOf(
  newPassword: ArchiveNewPassword,
  { passwords, clearPasswords }: Pick<ArchiveTurnState, 'passwords' | 'clearPasswords'>,
): { protection: ArchiveOutputProtection; outputPassword?: string } {
  if (newPassword.kind === 'NONE' || newPassword.kind === 'REMOVED') {
    return { protection: ArchiveOutputProtection.NONE };
  }
  if (newPassword.kind === 'SAME') {
    return { protection: ArchiveOutputProtection.SOURCE };
  }
  const password = newPassword.kind === 'CANDIDATE' ? passwords.at(newPassword.index) : undefined;
  // PASSWORD with none asks the user for it; a value only guessed at never protects a file.
  const usable = password !== undefined && clearPasswords.includes(password);
  return {
    protection: ArchiveOutputProtection.PASSWORD,
    ...(usable ? { outputPassword: password } : {}),
  };
}

export function fallbackPlan(turn: ArchiveTurnState): ArchivePlan {
  const { latest, passwords, latestClear, target } = turn;
  return (
    followUpPlan(turn) ??
    fallbackArchivePlan(latest.content, target.locked, passwords.length, latestClear.length)
  );
}

// The reply to "what is its password?" opens the archive: the new file is locked only if the
// interrupted request asked for that, whatever the planner answered.
export function withoutAnswerAsNewPassword(turn: ArchiveTurnState, plan: ArchivePlan): ArchivePlan {
  const { previousResult, latest, latestPasswords, latestClear, passwords, target } = turn;
  const chosen =
    plan.newPassword.kind === 'CANDIDATE' ? passwords.at(plan.newPassword.index) : undefined;
  const isAnswer =
    ASKED_FOR_ARCHIVE_PASSWORD.has(previousResult ?? '') &&
    latestPasswords.length === 1 &&
    chosen === latestPasswords[0];
  if (!isAnswer) {
    return plan;
  }
  const own = fallbackArchivePlan(
    latest.content,
    target.locked,
    passwords.length,
    latestClear.length,
  );
  const interrupted = interruptedRequest(turn);
  return FILE_ACTIONS.has(own.action) || interrupted === undefined
    ? plan
    : { ...plan, newPassword: interrupted.newPassword };
}

// The request that was interrupted: a wrong guess or a bare answer in between is not it.
function interruptedRequest(turn: ArchiveTurnState): ArchivePlan | undefined {
  return (
    turn.interrupted ??
    turn.earlier
      .map((message) => requestOf(message, turn))
      .find((plan) => FILE_ACTIONS.has(plan.action))
  );
}

// An answer to the last reply's question carries on the request that asked it.
function followUpPlan(turn: ArchiveTurnState): ArchivePlan | null {
  const { previousResult, latestPasswords, latest } = turn;
  if (previousResult === null) {
    return null;
  }
  const interrupted = interruptedRequest(turn);
  const picked = ASKED_FOR_FORMAT.has(previousResult) ? namedFormatOf(latest.content) : undefined;
  if (picked !== undefined && interrupted !== undefined) {
    return { ...interrupted, action: ArchiveTurnAction.REPACKAGE, format: picked };
  }
  if (latestPasswords.length === 0) {
    return null;
  }
  const format = targetFormatOf(latest.content) ?? interrupted?.format;
  const chosen = format === undefined ? {} : { format };
  if (ASKED_FOR_NEW_PASSWORD.has(previousResult)) {
    const given = turn.latestClear.length > 0;
    return {
      action: ArchiveTurnAction.REPACKAGE,
      newPassword: given ? { kind: 'CANDIDATE', index: 0 } : { kind: 'UNSPECIFIED' },
      ...chosen,
      ...(interrupted?.windowsCompatible ? { windowsCompatible: true } : {}),
    };
  }
  return ASKED_FOR_ARCHIVE_PASSWORD.has(previousResult) && interrupted !== undefined
    ? { ...interrupted, ...chosen }
    : null;
}

// An earlier request, its new password pointing at the one that message itself gave.
function requestOf(message: ChatMessage, turn: ArchiveTurnState): ArchivePlan {
  const own = findClearPasswords(message.content);
  const { passwords, target } = turn;
  const plan = fallbackArchivePlan(message.content, target.locked, passwords.length, own.length);
  if (plan.newPassword.kind !== 'CANDIDATE') {
    return plan;
  }
  const index = passwords.indexOf(own[0] ?? '');
  return {
    ...plan,
    newPassword: index < 0 ? { kind: 'UNSPECIFIED' } : { kind: 'CANDIDATE', index },
  };
}

export function fileIdsOf(message: ChatMessage | undefined): string[] {
  const metadata = message?.metadata as Record<string, unknown> | null | undefined;
  const fileIds = metadata?.['fileIds'];
  return Array.isArray(fileIds) ? fileIds.filter((id): id is string => typeof id === 'string') : [];
}

/** The files a reply gave the user. */
export function deliveredIdsOf(message: ChatMessage): string[] {
  const metadata = message.metadata as Record<string, unknown> | null | undefined;
  const ids: unknown =
    metadata === null || metadata === undefined
      ? undefined
      : Reflect.get(metadata, DELIVERED_FILE_IDS_METADATA_KEY);
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

export function lastArchiveResult(messages: readonly ChatMessage[]): string | null {
  const assistant = [...messages].reverse().find((m) => m.role === MessageRole.ASSISTANT);
  const metadata = assistant?.metadata as Record<string, unknown> | null | undefined;
  const result = metadata?.['archiveResult'];
  const code =
    typeof result === 'object' && result !== null ? Reflect.get(result, 'code') : undefined;
  return typeof code === 'string' ? code : null;
}
