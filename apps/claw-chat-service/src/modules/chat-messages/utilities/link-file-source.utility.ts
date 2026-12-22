import { detectUrlsInText } from '@claw/shared-utilities';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { DELIVERED_FILE_IDS_METADATA_KEY } from '../constants/link-file.constants';
import type { GeneratedRef, LinkFilePlan, LinkFileSources } from '../types/link-file-turn.types';
import { fileIdsOf } from './archive-turn.utility';
import { deliverableLink, namedFormat } from './link-file-planner.utility';

/**
 * What the message can be about: its own link or file, else (when it is short enough to be a
 * follow-up) the newest one earlier in the chat. Null: this step has nothing to act on.
 */
export function sourcesOf(input: {
  messages: readonly ChatMessage[];
  latest: ChatMessage;
  instruction: string;
  isGenerationTurn: boolean;
  followUpMaxChars: number;
}): LinkFileSources | null {
  const { messages, latest, instruction, isGenerationTurn, followUpMaxChars } = input;
  // Emoji or punctuation alone (and a bare link) name nothing to do. Told apart by having no letter
  // or digit, never by a word list, so a greeting in words still reaches the model.
  if (!/[\p{L}\p{N}]/u.test(instruction)) {
    return null;
  }
  const url = deliverableLink(detectUrlsInText(latest.content));
  const fileId = fileIdsOf(latest).at(0);
  if (url !== undefined) {
    return { url, ...(fileId === undefined ? {} : { fileId }), fromEarlier: false };
  }
  // No word is required: a short message may point at what is already there; a model decides.
  const mayPoint =
    isGenerationTurn || instruction.length <= followUpMaxChars || namedFormat(instruction) !== null;
  if (!mayPoint) {
    return null;
  }
  return fileId === undefined ? earlierSources(messages, latest) : { fileId, fromEarlier: false };
}

/** True when the latest user message itself holds a link to take or an attached file. */
export function bringsItsOwnSource(messages: readonly ChatMessage[]): boolean {
  const latest = [...messages].reverse().find((message) => message.role === MessageRole.USER);
  return (
    latest !== undefined &&
    (deliverableLink(detectUrlsInText(latest.content)) !== undefined ||
      fileIdsOf(latest).length > 0)
  );
}

/** The one source used: the file when the planner meant it or there is no link. */
export function sourceOf(
  plan: LinkFilePlan,
  sources: LinkFileSources,
): { url?: string; fileId?: string; generation?: GeneratedRef } {
  if (sources.url === undefined || (plan.source === 'FILE' && sources.fileId !== undefined)) {
    return sources.generation === undefined
      ? { fileId: sources.fileId }
      : { generation: sources.generation };
  }
  return { url: sources.url };
}

/** The newest file, picture or link before the latest message ("now as jpg"). */
export function earlierSources(
  messages: readonly ChatMessage[],
  latest: ChatMessage,
): LinkFileSources | null {
  for (let index = messages.lastIndexOf(latest) - 1; index >= 0; index -= 1) {
    const message = messages.at(index);
    if (message === undefined) {
      continue;
    }
    const fileId = deliveredFileIdOf(message) ?? fileIdsOf(message).at(0);
    if (fileId !== undefined) {
      return { fileId, fromEarlier: true };
    }
    const generation = generationOf(message);
    if (generation !== undefined) {
      return { generation, fromEarlier: true };
    }
    if (message.role === MessageRole.USER) {
      const url = deliverableLink(detectUrlsInText(message.content));
      if (url !== undefined) {
        return { url, fromEarlier: true };
      }
    }
  }
  return null;
}

/** The last few turns as short lines, for the planner to read a bare follow-up with. */
export function describeTurns(
  messages: readonly ChatMessage[],
  latest: ChatMessage,
  limits: { turns: number; turnMaxChars: number },
): string[] {
  if (limits.turns === 0) {
    return [];
  }
  const before = messages.slice(0, Math.max(0, messages.lastIndexOf(latest)));
  return before.slice(-limits.turns).map((message) => {
    const carried = deliveredFileIdOf(message) ?? fileIdsOf(message).at(0) ?? generationOf(message);
    const mark = carried === undefined ? '' : ' [has a file]';
    return `${message.role}${mark}: ${message.content.slice(0, limits.turnMaxChars)}`;
  });
}

function metadataOf(message: ChatMessage, key: string): unknown {
  const metadata = message.metadata;
  return typeof metadata === 'object' && metadata !== null ? Reflect.get(metadata, key) : undefined;
}

function generationOf(message: ChatMessage): GeneratedRef | undefined {
  const type = metadataOf(message, 'type');
  const id = metadataOf(message, 'generationId');
  if (typeof id !== 'string') {
    return undefined;
  }
  if (type === 'image_generation') {
    return { kind: 'image', id };
  }
  return type === 'file_generation' ? { kind: 'file', id } : undefined;
}

function deliveredFileIdOf(message: ChatMessage): string | undefined {
  const ids = metadataOf(message, DELIVERED_FILE_IDS_METADATA_KEY);
  const first: unknown = Array.isArray(ids) ? ids.at(0) : undefined;
  return typeof first === 'string' ? first : undefined;
}
