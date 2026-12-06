import {
  PLATFORM_CONTENT_MAX_AUTHOR_CHARS,
  PLATFORM_CONTENT_MAX_CAPTION_CHARS,
  PLATFORM_CONTENT_MAX_COMMENT_CHARS,
  PLATFORM_CONTENT_MAX_COMMENTS,
  PLATFORM_CONTENT_MAX_IMAGE_NOTE_CHARS,
  PLATFORM_CONTENT_MAX_IMAGE_NOTES,
  PLATFORM_CONTENT_MAX_TITLE_CHARS,
  PLATFORM_CONTENT_MAX_TRANSCRIPT_LINE_CHARS,
  PLATFORM_CONTENT_MAX_TRANSCRIPT_LINES,
  PLATFORM_CONTENT_MAX_WARNINGS,
} from '../constants/platform-content.constants';
import type {
  PlatformContentComment,
  PlatformContentRecord,
} from '../types/platform-content.types';
import { clampText } from './text.utility';

function optional(value: string | undefined, max: number): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const clamped = clampText(value, max);
  return clamped.length > 0 ? clamped : undefined;
}

/** At most 20 comments, empty ones dropped, every text clamped and fence-safe. */
export function capComments(comments: readonly PlatformContentComment[]): PlatformContentComment[] {
  const kept: PlatformContentComment[] = [];
  for (const comment of comments) {
    const text = clampText(comment.text, PLATFORM_CONTENT_MAX_COMMENT_CHARS);
    if (text.length === 0) {
      continue;
    }
    const author = optional(comment.author, PLATFORM_CONTENT_MAX_AUTHOR_CHARS);
    kept.push({
      text,
      ...(author === undefined ? {} : { author }),
      ...(comment.publishedAt === undefined ? {} : { publishedAt: comment.publishedAt }),
    });
    if (kept.length >= PLATFORM_CONTENT_MAX_COMMENTS) {
      break;
    }
  }
  return kept;
}

/**
 * Every record, from any adapter, goes through this before it leaves the module: the caps and the fence-safe
 * text do not depend on each adapter remembering them.
 */
export function normalizeRecord(record: PlatformContentRecord): PlatformContentRecord {
  const title = optional(record.title, PLATFORM_CONTENT_MAX_TITLE_CHARS);
  const caption = optional(record.caption, PLATFORM_CONTENT_MAX_CAPTION_CHARS);
  const author = optional(record.author, PLATFORM_CONTENT_MAX_AUTHOR_CHARS);
  const transcript = record.transcript
    ?.slice(0, PLATFORM_CONTENT_MAX_TRANSCRIPT_LINES)
    .map((line) => ({
      ...(line.t === undefined ? {} : { t: line.t }),
      text: clampText(line.text, PLATFORM_CONTENT_MAX_TRANSCRIPT_LINE_CHARS),
    }))
    .filter((line) => line.text.length > 0);
  const imageNotes = record.imageNotes
    ?.slice(0, PLATFORM_CONTENT_MAX_IMAGE_NOTES)
    .map((note) => clampText(note, PLATFORM_CONTENT_MAX_IMAGE_NOTE_CHARS))
    .filter((note) => note.length > 0);
  return {
    platform: record.platform,
    canonicalUrl: record.canonicalUrl,
    kind: record.kind,
    ...(title === undefined ? {} : { title }),
    ...(caption === undefined ? {} : { caption }),
    ...(author === undefined ? {} : { author }),
    ...(record.publishedAt === undefined ? {} : { publishedAt: record.publishedAt }),
    ...(record.thumbnailUrl === undefined ? {} : { thumbnailUrl: record.thumbnailUrl }),
    ...(transcript === undefined ? {} : { transcript }),
    ...(imageNotes === undefined ? {} : { imageNotes }),
    comments: capComments(record.comments),
    provenance: record.provenance,
    warnings: record.warnings
      .slice(0, PLATFORM_CONTENT_MAX_WARNINGS)
      .map((warning) => clampText(warning, 200)),
  };
}
