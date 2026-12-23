import type { FileSourceHandle } from '@claw/shared-types';
import { detectUrlsInText } from '@claw/shared-utilities';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import {
  DELIVERED_FILE_IDS_METADATA_KEY,
  GENERATED_KINDS,
  MEDIA_PLATFORM_HOSTS,
} from '../../chat-messages/constants/link-file.constants';
import { fileIdsOf } from '../../chat-messages/utilities/archive-turn.utility';
import { readStoredMediaGenerations } from '../../chat-messages/utilities/media-metadata.utility';
import { storedMediaLinksOf } from '../../chat-messages/utilities/media-link.utility';
import { FileRefOrigin } from '../enums/file-ref-origin.enum';
import type { FileCandidate } from '../types/file-turn.types';

export function latestUserMessage(messages: readonly ChatMessage[]): ChatMessage | undefined {
  return [...messages].reverse().find((message) => message.role === MessageRole.USER);
}

export function metadataValue(message: ChatMessage | undefined, key: string): unknown {
  const metadata = message?.metadata;
  return typeof metadata === 'object' && metadata !== null ? Reflect.get(metadata, key) : undefined;
}

/** True for a link of a media platform: its page is not the file the user means. */
export function isPlatformLink(url: string): boolean {
  if (!URL.canParse(url)) {
    return false;
  }
  const host = new URL(url).hostname.toLowerCase().replace(/\.$/u, '');
  return [...MEDIA_PLATFORM_HOSTS].some(
    (platform) => host === platform || host.endsWith(`.${platform}`),
  );
}

/**
 * Everything the turn can act on, numbered before anything is looked up, so a handle means the same
 * file when routing reads the list and when the turn is carried out. This message's files are ATTn
 * and its links LINKn; earlier files are FILEn, newest first.
 */
export function fileCandidates(
  messages: readonly ChatMessage[],
  latest: ChatMessage,
  maxItems: number,
): FileCandidate[] {
  const at = messages.lastIndexOf(latest);
  const earlier = messages.slice(0, Math.max(0, at)).reverse();
  const now = FileRefOrigin.NOW;
  const attached = numbered('ATT', ownFileIds(latest), (fileId) => ({ fileId, origin: now }));
  const links = numbered(
    'LINK',
    unique([...linksOf(latest), ...earlier.flatMap((message) => linksOf(message))]),
    (url) => ({
      url,
      platform: isPlatformLink(url),
      origin: linksOf(latest).includes(url) ? now : FileRefOrigin.EARLIER,
    }),
  );
  const seen = new Set(ownFileIds(latest));
  const files = earlier
    .flatMap((message) => storedThings(message))
    .filter((thing) => {
      const key = thing.fileId ?? `${thing.generation?.kind ?? ''}:${thing.generation?.id ?? ''}`;
      const isNew = !seen.has(key);
      seen.add(key);
      return isNew;
    });
  const stored = numbered('FILE', files, (thing) => ({ ...thing, origin: FileRefOrigin.EARLIER }));
  // A link or file of this message is never pushed out by older ones.
  const mine = [...attached, ...links.filter((link) => link.origin === now)];
  const older = [...stored, ...links.filter((link) => link.origin !== now)];
  return [...mine, ...older].slice(0, maxItems);
}

function numbered<T>(
  prefix: 'ATT' | 'LINK' | 'FILE',
  values: readonly T[],
  build: (value: T) => Omit<FileCandidate, 'handle'>,
): FileCandidate[] {
  return values.map((value, index) => ({
    handle: `${prefix}${String(index + 1)}` as FileSourceHandle,
    ...build(value),
  }));
}

/** The files a message brought, without the videos the platform itself fetched from a link in it. */
function ownFileIds(message: ChatMessage): string[] {
  const fetched = new Set(storedMediaLinksOf(message.metadata).map((link) => link.fileId));
  return unique(fileIdsOf(message)).filter((id) => !fetched.has(id));
}

function linksOf(message: ChatMessage): string[] {
  return message.role === MessageRole.USER ? unique(detectUrlsInText(message.content)) : [];
}

function storedThings(message: ChatMessage): Pick<FileCandidate, 'fileId' | 'generation'>[] {
  const delivered: unknown = metadataValue(message, DELIVERED_FILE_IDS_METADATA_KEY);
  const ids = Array.isArray(delivered)
    ? delivered.filter((id): id is string => typeof id === 'string')
    : [];
  return [
    ...[...ids, ...ownFileIds(message)].map((fileId) => ({ fileId })),
    ...generationsOf(message).map((generation) => ({ generation })),
  ];
}

function generationsOf(message: ChatMessage): NonNullable<FileCandidate['generation']>[] {
  const type = metadataValue(message, 'type');
  const id = metadataValue(message, 'generationId');
  const cards = readStoredMediaGenerations(message.metadata).map((card) => ({
    kind: card.kind,
    id: card.id,
  }));
  const kind = typeof type === 'string' ? GENERATED_KINDS.get(type) : undefined;
  return typeof id === 'string' && kind !== undefined ? [{ kind, id }, ...cards] : cards;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
