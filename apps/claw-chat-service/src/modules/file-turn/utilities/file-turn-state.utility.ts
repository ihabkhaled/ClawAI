import { type FileIntent } from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { fileIntentSchema } from '../constants/file-intent.constants';
import {
  FILE_DELETE_METADATA_KEY,
  FILE_RUN_COUNTER_METADATA_KEY,
  FILE_TURN_METADATA_KEY,
} from '../constants/file-turn.constants';
import { FileDeleteStatus } from '../enums/file-delete-status.enum';
import { FilePendingKind } from '../enums/file-pending-kind.enum';
import type { FileDeleteCard, OpenDelete } from '../types/file-library.types';
import type { FilePending, FileRef } from '../types/file-turn.types';
import { metadataValue } from './file-candidates.utility';

const PENDING_KINDS: ReadonlySet<unknown> = new Set(Object.values(FilePendingKind));

/** The answer the user is reacting to: the last assistant row of the window. */
export function lastAnswer(messages: readonly ChatMessage[]): ChatMessage | undefined {
  return [...messages].reverse().find((message) => message.role === MessageRole.ASSISTANT);
}

/** What the last answer is still waiting for, or null. */
export function pendingOf(messages: readonly ChatMessage[]): FilePending | null {
  const state = record(metadataValue(lastAnswer(messages), FILE_TURN_METADATA_KEY));
  const pending = record(state?.['pending']);
  if (pending === null || !PENDING_KINDS.has(pending['kind'])) {
    return null;
  }
  const intent = fileIntentSchema.safeParse(pending['intent']);
  if (!intent.success || !Array.isArray(pending['refs'])) {
    return null;
  }
  return {
    kind: pending['kind'] as FilePendingKind,
    question: textOf(pending['question']),
    request: textOf(pending['request']),
    intent: intent.data as FileIntent,
    refs: pending['refs'].filter(isRef),
  };
}

/** A delete that waits for a yes, with the id its token is kept under. */
export function openDelete(messages: readonly ChatMessage[]): OpenDelete | null {
  const message = lastAnswer(messages);
  return message === undefined ? null : deleteOf(message);
}

export function deleteOf(message: ChatMessage): OpenDelete | null {
  const card = deleteCardOf(message);
  const requestId = record(metadataValue(message, FILE_TURN_METADATA_KEY))?.['requestId'];
  return card?.status === FileDeleteStatus.NEEDS_CONFIRM && typeof requestId === 'string'
    ? { message, requestId, card }
    : null;
}

/** The delete card of an answer, whatever its state. */
export function deleteCardOf(message: ChatMessage): FileDeleteCard | null {
  const card = record(metadataValue(message, FILE_DELETE_METADATA_KEY));
  return typeof card?.['status'] === 'string' && Array.isArray(card['items'])
    ? (card as unknown as FileDeleteCard)
    : null;
}

/** True when the last answer asked for a password: the next message is one, not a request. */
export function waitsForFilePassword(messages: readonly ChatMessage[]): boolean {
  return pendingOf(messages)?.kind === FilePendingKind.PASSWORD;
}

/** Links whose content the user already said they may copy, in this chat. */
export function confirmedRights(messages: readonly ChatMessage[]): ReadonlySet<string> {
  const urls = messages.flatMap((message) => {
    const links = record(metadataValue(message, FILE_TURN_METADATA_KEY))?.['rightsFor'];
    return message.role === MessageRole.ASSISTANT && Array.isArray(links)
      ? links.filter((url): url is string => typeof url === 'string')
      : [];
  });
  return new Set(urls);
}

/** How many times this user turn was run again: a new run may make its file again. */
export function runCounterOf(message: ChatMessage | undefined): number {
  const counter = metadataValue(message, FILE_RUN_COUNTER_METADATA_KEY);
  return typeof counter === 'number' && Number.isInteger(counter) && counter > 0 ? counter : 0;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isRef(value: unknown): value is FileRef {
  const ref = record(value);
  return typeof ref?.['handle'] === 'string' && typeof ref['name'] === 'string';
}
