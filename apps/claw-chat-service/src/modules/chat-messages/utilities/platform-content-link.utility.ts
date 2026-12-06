import { isIP } from 'node:net';

import { MediaLinkFailureCode } from '@claw/shared-types';

import { MediaLinkOrigin } from '../../../common/enums/media-link-origin.enum';
import { PlatformContentBlockedReason } from '../../../common/enums/platform-content-blocked-reason.enum';
import { PlatformContentProvenance } from '../../../common/enums/platform-content-provenance.enum';
import { PlatformContentStatus } from '../../../common/enums/platform-content-status.enum';
import {
  PLATFORM_CONTENT_MAX_COMMENT_CHARS,
  PLATFORM_CONTENT_MAX_COMMENTS,
  PLATFORM_CONTENT_MAX_FIELD_CHARS,
  PLATFORM_CONTENT_MAX_IMAGE_NOTE_CHARS,
  PLATFORM_CONTENT_MAX_IMAGE_NOTES,
  PLATFORM_CONTENT_MAX_TEXT_CHARS,
  PLATFORM_CONTENT_MAX_TRANSCRIPT_CHARS,
  PLATFORM_CONTENT_MAX_TRANSCRIPT_LINES,
  PLATFORM_CONTENT_MAX_URL_CHARS,
  PLATFORM_CONTENT_MAX_WARNING_CHARS,
  PLATFORM_CONTENT_MAX_WARNINGS,
} from '../constants/media-link.constants';
import type { StoredMediaLink } from '../types/media-link-turn.types';
import type {
  PlatformContentComment,
  PlatformContentOutcome,
  PlatformContentRecord,
  PlatformContentTranscriptLine,
  StoredPlatformContent,
} from '../types/platform-content.types';
import { mediaLinkSiteName } from './media-link.utility';

/**
 * Only a plain public web address is sent to research-service: http(s), no credentials, a dotted host name (not an IP
 * literal, not `localhost`). Which hosts it actually reads is its own decision (exact-host adapters), so a look-alike
 * such as `youtube.com.evil.test` is answered `unsupported` there and never fetched.
 */
export function isPlatformContentCandidate(url: string): boolean {
  if (url.length > PLATFORM_CONTENT_MAX_URL_CHARS || !URL.canParse(url)) {
    return false;
  }
  const parsed = new URL(url);
  const host = parsed.hostname.replaceAll(/^\[|\]$/gu, '');
  return (
    (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
    parsed.username === '' &&
    parsed.password === '' &&
    host.includes('.') &&
    isIP(host) === 0 &&
    !host.endsWith('.local') &&
    !host.endsWith('.internal')
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim().slice(0, max)
    : undefined;
}

function knownValues<T extends string>(values: Record<string, T>, raw: unknown): T | undefined {
  return Object.values(values).find((value) => value === raw);
}

function commentsOf(raw: unknown): PlatformContentComment[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.slice(0, PLATFORM_CONTENT_MAX_COMMENTS).flatMap((entry: unknown) => {
    if (!isRecord(entry)) {
      return [];
    }
    const body = text(entry['text'], PLATFORM_CONTENT_MAX_COMMENT_CHARS);
    if (body === undefined) {
      return [];
    }
    const author = text(entry['author'], PLATFORM_CONTENT_MAX_FIELD_CHARS);
    const publishedAt = text(entry['publishedAt'], PLATFORM_CONTENT_MAX_FIELD_CHARS);
    return [
      {
        text: body,
        ...(author === undefined ? {} : { author }),
        ...(publishedAt === undefined ? {} : { publishedAt }),
      },
    ];
  });
}

function transcriptOf(raw: unknown): PlatformContentTranscriptLine[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  let used = 0;
  const kept: PlatformContentTranscriptLine[] = [];
  for (const entry of raw.slice(0, PLATFORM_CONTENT_MAX_TRANSCRIPT_LINES)) {
    const line = isRecord(entry)
      ? text(entry['text'], PLATFORM_CONTENT_MAX_COMMENT_CHARS)
      : undefined;
    if (line === undefined) {
      continue;
    }
    used += line.length;
    if (used > PLATFORM_CONTENT_MAX_TRANSCRIPT_CHARS) {
      break;
    }
    const at = isRecord(entry) ? entry['t'] : undefined;
    kept.push({
      text: line,
      ...(typeof at === 'number' && Number.isFinite(at) && at >= 0 ? { t: at } : {}),
    });
  }
  return kept;
}

function stringsOf(raw: unknown, max: number, maxChars: number): string[] {
  return Array.isArray(raw)
    ? raw.slice(0, max).flatMap((entry: unknown) => {
        const value = text(entry, maxChars);
        return value === undefined ? [] : [value];
      })
    : [];
}

/** research-service's JSON, read defensively and clamped; null when it is not a recognisable outcome. */
export function parsePlatformContentOutcome(raw: unknown): PlatformContentOutcome | null {
  if (!isRecord(raw)) {
    return null;
  }
  const status = knownValues(
    PlatformContentStatus as unknown as Record<string, PlatformContentStatus>,
    raw['status'],
  );
  const message = text(raw['message'], PLATFORM_CONTENT_MAX_WARNING_CHARS) ?? '';
  switch (status) {
    case PlatformContentStatus.OK:
      return recordOutcome(raw['record']);
    case PlatformContentStatus.BLOCKED: {
      const reason =
        knownValues(
          PlatformContentBlockedReason as unknown as Record<string, PlatformContentBlockedReason>,
          raw['reason'],
        ) ?? PlatformContentBlockedReason.UNAVAILABLE;
      return {
        status,
        platform: text(raw['platform'], PLATFORM_CONTENT_MAX_FIELD_CHARS) ?? '',
        reason,
        message,
      };
    }
    case PlatformContentStatus.UNSUPPORTED:
    case PlatformContentStatus.DISABLED:
      return { status, message };
    case undefined:
      return null;
  }
}

function recordOutcome(raw: unknown): PlatformContentOutcome | null {
  if (!isRecord(raw)) {
    return null;
  }
  const provenance = knownValues(
    PlatformContentProvenance as unknown as Record<string, PlatformContentProvenance>,
    raw['provenance'],
  );
  const canonicalUrl = text(raw['canonicalUrl'], PLATFORM_CONTENT_MAX_URL_CHARS);
  const platform = text(raw['platform'], PLATFORM_CONTENT_MAX_FIELD_CHARS);
  if (
    provenance === undefined ||
    canonicalUrl === undefined ||
    platform === undefined ||
    !/^https?:\/\//iu.test(canonicalUrl)
  ) {
    return null;
  }
  const optional = (key: string, max: number): Record<string, string> => {
    const value = text(new Map(Object.entries(raw)).get(key), max);
    return value === undefined ? {} : { [key]: value };
  };
  const record: PlatformContentRecord = {
    platform,
    canonicalUrl,
    kind: (text(raw['kind'], 40) ?? 'post').replaceAll(/[^a-z-]/gu, ''),
    ...optional('title', PLATFORM_CONTENT_MAX_FIELD_CHARS),
    ...optional('caption', PLATFORM_CONTENT_MAX_TEXT_CHARS),
    ...optional('author', PLATFORM_CONTENT_MAX_FIELD_CHARS),
    ...optional('publishedAt', PLATFORM_CONTENT_MAX_FIELD_CHARS),
    transcript: transcriptOf(raw['transcript']),
    imageNotes: stringsOf(
      raw['imageNotes'],
      PLATFORM_CONTENT_MAX_IMAGE_NOTES,
      PLATFORM_CONTENT_MAX_IMAGE_NOTE_CHARS,
    ),
    comments: commentsOf(raw['comments']),
    provenance,
    warnings: stringsOf(
      raw['warnings'],
      PLATFORM_CONTENT_MAX_WARNINGS,
      PLATFORM_CONTENT_MAX_WARNING_CHARS,
    ),
  };
  return { status: PlatformContentStatus.OK, record };
}

/** The stored form of a record read by research-service: a text page, never downloaded or watched. */
export function platformContentLinkFrom(
  url: string,
  record: PlatformContentRecord,
): StoredMediaLink {
  const content: StoredPlatformContent = {
    provenance: record.provenance,
    kind: record.kind,
    ...(record.publishedAt === undefined ? {} : { publishedAt: record.publishedAt }),
    transcript: record.transcript ?? [],
    imageNotes: record.imageNotes ?? [],
    comments: record.comments.slice(0, PLATFORM_CONTENT_MAX_COMMENTS),
    warnings: record.warnings,
  };
  return {
    url,
    origin: MediaLinkOrigin.PASTED,
    platform: record.platform,
    canonicalUrl: record.canonicalUrl,
    title: record.title ?? mediaLinkSiteName(record.canonicalUrl),
    description: (record.caption ?? '').slice(0, PLATFORM_CONTENT_MAX_TEXT_CHARS),
    uploader: record.author ?? null,
    durationSeconds: null,
    captionLanguage: null,
    captionSource: null,
    transcript: [],
    content,
  };
}

/** A page the platform refused: nothing of it is known, and the next message that links it tries again. */
export function blockedPlatformLinkFrom(
  url: string,
  platform: string,
  reason: PlatformContentBlockedReason,
): StoredMediaLink {
  return {
    url,
    origin: MediaLinkOrigin.PASTED,
    platform,
    canonicalUrl: url,
    title: mediaLinkSiteName(url) || mediaLinkSiteName(platform),
    description: '',
    uploader: null,
    durationSeconds: null,
    captionLanguage: null,
    captionSource: null,
    transcript: [],
    failureCode: MediaLinkFailureCode.BLOCKED_BY_PLATFORM,
    blockedReason: reason,
  };
}
