import { LinkFileFormat } from '@claw/shared-types';

import { LinkFileTurnAction } from '../../../common/enums';
import type { GeneratedRef } from '../types/link-file-turn.types';

export const LINK_FILE_DELIVER_PATH = '/api/v1/internal/files/deliver';

/** Reported to the stream and stored as the reply's provider/model. */
export const LINK_FILE_PROVIDER = 'CLAW';
export const LINK_FILE_MODEL = 'link-file';

export const LINK_FILE_METADATA_KEY = 'linkFile';
export const DELIVERED_FILE_IDS_METADATA_KEY = 'deliveredFileIds';

/** Which service keeps what a message made, by the message's `metadata.type`. */
export const GENERATED_KINDS: ReadonlyMap<string, GeneratedRef['kind']> = new Map([
  ['image_generation', 'image'],
  ['video_generation', 'video'],
  ['file_generation', 'file'],
]);

/** image-service's internal routes, by kind of media. */
export const GENERATED_MEDIA_PATHS: ReadonlyMap<string, string> = new Map([
  ['image', '/api/v1/internal/images'],
  ['video', '/api/v1/internal/videos'],
  ['audio', '/api/v1/internal/audio'],
]);

/** How a user names a format in Latin letters, whatever language the rest of the message is in. */
export const LINK_FORMAT_ALIASES: ReadonlyMap<string, LinkFileFormat> = new Map([
  ['original', LinkFileFormat.ORIGINAL],
  ['png', LinkFileFormat.PNG],
  ['jpg', LinkFileFormat.JPG],
  ['jpeg', LinkFileFormat.JPG],
  ['webp', LinkFileFormat.WEBP],
  ['pdf', LinkFileFormat.PDF],
  ['docx', LinkFileFormat.DOCX],
  ['doc', LinkFileFormat.DOCX],
  ['word', LinkFileFormat.DOCX],
  ['txt', LinkFileFormat.TXT],
  ['text', LinkFileFormat.TXT],
  ['md', LinkFileFormat.MD],
  ['markdown', LinkFileFormat.MD],
  ['html', LinkFileFormat.HTML],
  ['csv', LinkFileFormat.CSV],
  ['json', LinkFileFormat.JSON],
  ['xlsx', LinkFileFormat.XLSX],
  ['xls', LinkFileFormat.XLSX],
  ['excel', LinkFileFormat.XLSX],
  ['pptx', LinkFileFormat.PPTX],
  ['zip', LinkFileFormat.ZIP],
]);

/**
 * Types that are not text: nothing a text writer produces can be one of these, so a request for one
 * is refused, never written as .txt (ADR-315). The image ones are conversions when a source exists.
 */
export const BINARY_FILE_FORMATS: ReadonlySet<string> = new Set([
  ...['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'heic', 'avif', 'psd', 'ico'],
  ...['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'mp4', 'mov', 'avi', 'mkv', 'webm'],
  ...['exe', 'msi', 'apk', 'ipa', 'dmg', 'iso', 'bin', 'dll', 'jar'],
  ...['epub', 'mobi', 'rar', '7z', 'gz', 'tar', 'odt', 'ods', 'odp', 'rtf', 'ppt'],
]);

/** A format written after "as", "to", "into", "in" or a dot: what the person wants, not a mention. */
export const TARGETED_FORMAT_PATTERN =
  /(?:\b(?:as|to|into|in) (?:a |an )?\.?|(?<![\p{L}\p{N}])\.)([a-z0-9]{2,8})(?![\p{L}\p{N}])/giu;

/**
 * Format names that are also everyday words ("goes in a bin", "jam in a jar", "a pint of ipa"). In
 * prose they are a file type only when dotted (".jar"), alone, or named by the planner.
 */
export const EVERYDAY_WORD_FORMATS: ReadonlySet<string> = new Set([
  ...['bin', 'jar', 'tar', 'iso', 'ipa', 'dmg'],
]);

/** A format token anywhere: Latin letters next to any script ("صورة png", "转成PDF"). */
export const FORMAT_TOKEN_PATTERN = /(?<![a-z0-9])([a-z0-9]{2,8})(?![a-z0-9])/giu;

export const LINK_IN_TEXT_PATTERN = /(?:https?:\/\/|www\.)[^\s<>"'`]+/giu;

/** A link to a media platform: the media-link pipeline owns it (ADR-271). */
export const MEDIA_PLATFORM_HOSTS: ReadonlySet<string> = new Set([
  'youtube.com',
  'youtu.be',
  'vimeo.com',
  'dailymotion.com',
  'tiktok.com',
  'soundcloud.com',
  'spotify.com',
  'instagram.com',
  'facebook.com',
  'fb.watch',
  'youtube-nocookie.com',
  'dai.ly',
  'instagr.am',
]);

export const LINK_PLANNER_MESSAGE_MAX_CHARS = 1_500;

// invariant(security): no resize may ask for more pixels per side than this.
export const LINK_RESIZE_MAX_SIDE = 10_000;

// invariant(wire): one local database read by another service.
export const GENERATED_ASSET_LOOKUP_TIMEOUT_MS = 10_000;

export const PLAN_ACTIONS: ReadonlySet<string> = new Set(Object.values(LinkFileTurnAction));

// invariant(security): the longest question a planner model may put in a reply.
export const LINK_QUESTION_MAX_CHARS = 300;

export const WRITER_REFUSAL_SENTINEL = 'NO_FILE_CONTENT';
export const WRITER_REFUSAL_REASON_MAX_CHARS = 300;

/** What may stand right before a dotted type that is asked for: nothing, "a" or "an". */
export const DOTTED_TARGET_LEAD = /(?:^|\ban? )$/iu;

/** A letter or digit and a dot: the token after it is a file name's extension, not a type asked for. */
export const FILE_NAME_STEM = /[\p{L}\p{N}]\.$/u;

// invariant(wire): words that may follow the asked type ("please", "file", "من فضلك").
export const WRITER_TARGET_TAIL_WORDS = 2;

// invariant(wire): the longest order for the file behind a platform link; more words ask about it too.
export const PLATFORM_FILE_ORDER_WORDS = 8;
