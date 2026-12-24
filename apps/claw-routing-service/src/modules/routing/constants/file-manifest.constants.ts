import { z } from 'zod';
import { FileInputFamily } from '@claw/shared-types';

/** Handles are assigned by chat-service; nothing else names a source. */
export const FILE_MANIFEST_HANDLE = /^(?:ATT|LINK|FILE)\d{1,3}$/u;

// invariant(security): bounds an event payload field, so one message cannot grow memory or the prompt without limit
export const FILE_MANIFEST_MAX_RAW_ITEMS = 50;
// invariant(security): a file name longer than this is padding, not a name
export const FILE_MANIFEST_MAX_NAME = 80;
// invariant(security): the pending question is one short sentence the server wrote
export const FILE_MANIFEST_MAX_QUESTION = 300;

/** Hosts whose links are media pages, not files (the admin switch lives with the fetcher). */
export const FILE_PLATFORM_HOSTS: readonly string[] = [
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'vimeo.com',
  'instagram.com',
  'facebook.com',
  'x.com',
  'twitter.com',
  'soundcloud.com',
  'dailymotion.com',
];

export const fileManifestItemSchema = z.object({
  handle: z.string().regex(FILE_MANIFEST_HANDLE),
  name: z.string().max(2_000),
  mimeType: z.string().max(128).optional(),
  sizeBytes: z.number().int().nonnegative().optional(),
  pages: z.number().int().nonnegative().optional(),
  durationSec: z.number().nonnegative().optional(),
});

export const fileManifestSchema = z.object({
  items: z.array(z.unknown()),
  pendingQuestion: z.string().optional(),
});

/** Control, bidi and delimiter characters. */
export const FILE_UNSAFE_NAME = /[\p{Cc}\p{Cf}<>]/gu;
/** Where the host of a bare address ends, port included. */
export const FILE_AFTER_HOST = /[/:,;)\]]/u;
export const FILE_QUERY_OR_HASH = /[?#]/u;

export const FILE_MIME_FAMILIES: ReadonlyMap<string, FileInputFamily> = new Map([
  ['image', FileInputFamily.IMAGE],
  ['audio', FileInputFamily.AUDIO],
  ['video', FileInputFamily.VIDEO],
  ['text', FileInputFamily.TEXT],
]);
