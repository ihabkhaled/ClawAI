import { HighlightErrorCode, HighlightMediaKind } from '@claw/shared-types';
import { HttpStatus } from '@nestjs/common';

import { HighlightAssetKind, HighlightClipStatus } from '../../../../generated/prisma';

/** Injection token of the volume root; specs point it at a temp directory. */
export const HIGHLIGHT_CLIP_STORE_ROOT = Symbol('HIGHLIGHT_CLIP_STORE_ROOT');

/** What the clip volume holds, and the one file extension of each kind. */
export const HIGHLIGHT_STORE_EXTENSIONS: Readonly<Partial<Record<HighlightAssetKind, string>>> = {
  [HighlightAssetKind.CLIP_VIDEO]: 'mp4',
  [HighlightAssetKind.THUMBNAIL]: 'jpg',
  [HighlightAssetKind.CAPTIONS]: 'srt',
};
/** A server-built name: no separator, no dot but the extension's, within one stored segment. */
export const HIGHLIGHT_STORE_FILE_NAME_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9_-]{0,120}\.(?:mp4|jpg|srt)$/u;
/** A temporary copy beside its final name. The text after the marker is never a lease generation. */
export const HIGHLIGHT_STORE_COPY_SUFFIX = 'copy-';

/** HMAC context: the media key is derived from JWT_SECRET and used for nothing else. */
export const HIGHLIGHT_MEDIA_TOKEN_CONTEXT = 'highlight-media.v1';
/** A longer token is refused before any decoding. */
export const HIGHLIGHT_MEDIA_TOKEN_MAX_CHARS = 1024;
export const HIGHLIGHT_MEDIA_URL_PREFIX = '/api/v1/highlights/media/';
export const HIGHLIGHT_MEDIA_TOKEN_THROTTLE = { default: { limit: 120, ttl: 60_000 } };
/** A player asks for many ranges. */
export const HIGHLIGHT_MEDIA_FILE_THROTTLE = { default: { limit: 600, ttl: 60_000 } };

export const HIGHLIGHT_MEDIA_RANGE_MAX_CHARS = 100;
/** One byte range. Anything else (several ranges, another unit) is ignored, as HTTP allows. */
export const HIGHLIGHT_MEDIA_RANGE_PATTERN = /^bytes=(\d{0,15})-(\d{0,15})$/u;

export const HIGHLIGHT_MEDIA_ASSET_KINDS: Readonly<Record<HighlightMediaKind, HighlightAssetKind>> =
  {
    [HighlightMediaKind.VIDEO]: HighlightAssetKind.CLIP_VIDEO,
    [HighlightMediaKind.THUMBNAIL]: HighlightAssetKind.THUMBNAIL,
    [HighlightMediaKind.CAPTIONS]: HighlightAssetKind.CAPTIONS,
  };
export const HIGHLIGHT_MEDIA_CONTENT_TYPES: Readonly<Partial<Record<HighlightAssetKind, string>>> =
  {
    [HighlightAssetKind.CLIP_VIDEO]: 'video/mp4',
    [HighlightAssetKind.THUMBNAIL]: 'image/jpeg',
    [HighlightAssetKind.CAPTIONS]: 'application/x-subrip; charset=utf-8',
  };

/** A clip in one of these has no downloads. */
export const HIGHLIGHT_MEDIA_GONE_CLIP_STATUSES: readonly HighlightClipStatus[] = [
  HighlightClipStatus.DELETED,
  HighlightClipStatus.EXPIRED,
];

/** The download name comes from the clip title: model or user text. */
export const HIGHLIGHT_MEDIA_NAME_MAX_INPUT_CHARS = 200;
export const HIGHLIGHT_MEDIA_NAME_MAX_CHARS = 80;
/** Control, direction and lone surrogate characters, which a file name must not carry. */
export const HIGHLIGHT_MEDIA_NAME_HIDDEN_PATTERN =
  /[\p{Cc}\p{Cs}\u2028\u2029\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu;
/** Characters a file system gives a meaning to. */
export const HIGHLIGHT_MEDIA_NAME_RESERVED_PATTERN = /[\\/:*?"<>|]/gu;

/** The path segment after this is a bearer token and never reaches a log. */
export const HIGHLIGHT_MEDIA_LOG_PATTERN = /(\/highlights\/media\/)[^/?#\s]+/gu;
export const HIGHLIGHT_MEDIA_LOG_REPLACEMENT = '$1[REDACTED]';

/** The codes the media routes raise. Anything else is a 422. */
export const HIGHLIGHT_MEDIA_ERROR_STATUS: Readonly<
  Partial<Record<HighlightErrorCode, HttpStatus>>
> = {
  [HighlightErrorCode.HIGHLIGHT_NOT_FOUND]: HttpStatus.NOT_FOUND,
  [HighlightErrorCode.HIGHLIGHT_ASSET_MISSING]: HttpStatus.NOT_FOUND,
  [HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY]: HttpStatus.CONFLICT,
  [HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED]: HttpStatus.GONE,
  [HighlightErrorCode.HIGHLIGHT_MEDIA_TOKEN_INVALID]: HttpStatus.FORBIDDEN,
};
