import {
  ARCHIVE_AUTOMATIC_CAPTION_PATTERN,
  ARCHIVE_CAPTION_FILE_PATTERN,
  ARCHIVE_CAPTION_LANGUAGE_PATTERN,
  ARCHIVE_MAX_FILE_NAME_CHARS,
  ARCHIVE_MAX_FILES_SCANNED,
} from '../constants/platform-transcript.constants';
import type { PlatformCaptionTrack } from '../types/platform-transcript.types';
import { asArray, asRecord, asString } from './social-json.util';

/** archive.org writes flags as `"true"` or `true`. */
function isSet(value: unknown): boolean {
  return value === true || value === 'true';
}

/** A file name inside the item: sub-folders are fine, climbing out of it is not. */
function isInsideItem(name: string): boolean {
  return (
    name.length <= ARCHIVE_MAX_FILE_NAME_CHARS &&
    name.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

function trackOf(id: string, node: unknown): PlatformCaptionTrack[] {
  const file = asRecord(node);
  const name = asString(file?.['name']);
  if (
    name === undefined ||
    isSet(file?.['private']) ||
    !ARCHIVE_CAPTION_FILE_PATTERN.test(name) ||
    !isInsideItem(name)
  ) {
    return [];
  }
  const path = name
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return [
    {
      url: `https://archive.org/download/${encodeURIComponent(id)}/${path}`,
      language: ARCHIVE_CAPTION_LANGUAGE_PATTERN.exec(name)?.[1],
      automatic: ARCHIVE_AUTOMATIC_CAPTION_PATTERN.test(name),
    },
  ];
}

/**
 * The caption files an item offers to everyone, from its public metadata. An access-restricted or dark item (the
 * TV news archive, a lending book) and a `private` file are never asked for.
 */
export function archiveCaptionTracks(id: string, metadata: unknown): PlatformCaptionTrack[] {
  const root = asRecord(metadata);
  const restricted =
    isSet(root?.['is_dark']) || isSet(asRecord(root?.['metadata'])?.['access-restricted-item']);
  return restricted
    ? []
    : asArray(root?.['files'])
        .slice(0, ARCHIVE_MAX_FILES_SCANNED)
        .flatMap((node) => trackOf(id, node));
}
