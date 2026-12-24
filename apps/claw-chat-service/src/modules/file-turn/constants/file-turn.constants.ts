import {
  FileAction,
  FileErrorCode,
  FileFormat,
  FileMissing,
  LinkFileResultCode,
} from '@claw/shared-types';

import type { LinkReplyKey } from '../../chat-messages/types/link-file-turn.types';
import type { FileTurnReplyKey } from '../types/file-turn-reply.types';

export const FILE_TRANSFORM_PATH = '/api/v1/internal/files/transform';
export const FILE_TRANSFORM_FINISHED_PATH = '/api/v1/internal/files/transform/finished';
export const FILE_TRANSFORM_CAPABILITIES_PATH = '/api/v1/internal/files/transform/capabilities';
export const FILE_METADATA_PATH = '/api/v1/internal/files/metadata-internal';
export const FILE_MANAGE_PATH = '/api/v1/internal/file-manage';
export const PLATFORM_MEDIA_PATH = '/api/v1/internal/platform-media/deliver';
export const TURN_INTENT_PATH = '/api/v1/internal/routing/turn-intent';

// invariant(wire): one database read by another service of this platform.
export const FILE_LOOKUP_TIMEOUT_MS = 10_000;

// invariant(wire): the file-service deadline a caller has to outlast (380 s of waits + 90 s for file memory); used until it says its own.
export const TRANSFORM_FALLBACK_WAIT_MS = 480_000;

// invariant(wire): how long an answer about switched-on engines is reused, so an admin change lands in a minute.
export const TRANSFORM_CAPABILITIES_TTL_MS = 60_000;

/**
 * The longest a surface looks whether a send is file work: a locked archive it is about is opened there.
 * invariant(wire): the edge ends these requests after 60 s, and routing's reading takes up to 25 s of them.
 */
export const FILE_WORK_LOOK_MAX_MS = 30_000;

/** `errorParams.reason` of a format that was not made because the user pressed Stop. */
export const FILE_STOPPED_REASON = 'stopped';
/** `errorParams.reason` of file-service: an earlier delivery of the same request is still at work. */
export const FILE_ALREADY_RUNNING_REASON = 'already_running';
/** What the platform's own reason says better than its code, by `errorParams.reason`. */
export const REPLY_BY_REASON: ReadonlyMap<string, FileTurnReplyKey> = new Map<
  string,
  FileTurnReplyKey
>([
  [FILE_STOPPED_REASON, 'stopped'],
  // file-service made it for an earlier delivery of this request and no longer has the answer.
  ['already_finished', 'notFinished'],
  // The planned change names a place the file does not have: trying again would not help.
  ['target_not_found', 'badEdit'],
  ['target_ambiguous', 'badEdit'],
  ['bad_plan', 'badEdit'],
]);
/** "3000 px wide" of a tiny logo, a crop past the edge: nothing is wrong with the file's size. */
export const UNREACHABLE_LIMITS: ReadonlySet<string> = new Set([
  'upscaleFactor',
  'cropRight',
  'cropBottom',
]);
/** `window` of a refusal that means too many files failed, not that the plan's day is used up. */
export const FAILURE_CAP_WINDOW = 'HOUR';

// invariant(wire): asked again after this long while an earlier delivery of a conversion ends.
export const TRANSFORM_REPEAT_RETRY_MS = 5_000;

/** Assistant metadata written by a file turn. */
export const FILE_TURN_METADATA_KEY = 'fileTurn';
export const FILE_TRANSFORM_METADATA_KEY = 'fileTransform';
export const FILE_DELETE_METADATA_KEY = 'fileDelete';
export const FILE_SEND_METADATA_KEY = 'fileSend';
/** User row metadata: how many times this turn was run again. Part of the allowance key. */
export const FILE_RUN_COUNTER_METADATA_KEY = 'fileRunCounter';

/** Reported to the stream and stored as the reply's provider/model. */
export const FILE_TURN_PROVIDER = 'CLAW';
export const FILE_TURN_MODEL = 'file-turn';

// invariant(wire): the longest `pendingQuestion` routing accepts.
export const PENDING_QUESTION_MAX_CHARS = 300;

/** What a file is called for routing while its real name cannot be read. */
export const UNKNOWN_FILE_NAME = 'file';

// invariant(security): the longest model sentence shown in a refusal or a question.
export const MODEL_REPLY_MAX_CHARS = 400;

// invariant(wire): the longest `prompt` file-generation-service accepts; it only names the file.
export const RENDER_PROMPT_MAX_CHARS = 100_000;

export const FILE_DELETE_TOKEN_KEY_PREFIX = 'chat:file-delete:';
/** Read and remove in one step, so two clicks can never both confirm. */
export const FILE_DELETE_CLAIM_SCRIPT =
  "local v = redis.call('GET', KEYS[1]); if v then redis.call('DEL', KEYS[1]) end; return v";

/** Actions that hand a file to an engine. */
export const FILE_TRANSFORM_ACTIONS: ReadonlySet<FileAction> = new Set([
  FileAction.CONVERT,
  FileAction.EDIT,
  FileAction.FETCH,
  FileAction.ARCHIVE,
]);

/** The user's stored files: found, deleted or sent, never made. */
export const FILE_LIBRARY_ACTIONS: ReadonlySet<FileAction> = new Set([
  FileAction.SEARCH_FILES,
  FileAction.DELETE_FILES,
  FileAction.SEND_FILE,
]);

/** Decided by the request itself, whatever kind of turn routing called it. */
export const FILE_ALWAYS_OURS: ReadonlySet<FileAction> = new Set([
  ...FILE_LIBRARY_ACTIONS,
  FileAction.ASK,
  FileAction.REFUSE,
]);

/** Prose a writer model may change and hand back in the same format. A table is never one of them. */
export const WRITER_EDITABLE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.TXT,
  FileFormat.MD,
  FileFormat.HTML,
]);

export const OFFICE_EDIT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.DOCX,
  FileFormat.XLSX,
  FileFormat.PPTX,
]);

/** Formats a file name cannot be trusted for less than its bytes; read off the MIME type first. */
export const FORMAT_BY_MIME: ReadonlyMap<string, FileFormat> = new Map([
  ['image/jpeg', FileFormat.JPG],
  ['image/png', FileFormat.PNG],
  ['image/webp', FileFormat.WEBP],
  ['image/gif', FileFormat.GIF],
  ['image/heic', FileFormat.HEIC],
  ['image/heif', FileFormat.HEIC],
  ['image/svg+xml', FileFormat.SVG],
  ['application/pdf', FileFormat.PDF],
  ['audio/mpeg', FileFormat.MP3],
  ['audio/mp4', FileFormat.M4A],
  ['audio/x-m4a', FileFormat.M4A],
  ['audio/wav', FileFormat.WAV],
  ['audio/ogg', FileFormat.OGG],
  ['video/mp4', FileFormat.MP4],
  ['video/webm', FileFormat.WEBM],
  ['video/quicktime', FileFormat.MOV],
  ['text/csv', FileFormat.CSV],
  ['text/plain', FileFormat.TXT],
  ['text/markdown', FileFormat.MD],
  ['application/json', FileFormat.JSON],
  ['application/zip', FileFormat.ZIP],
]);

/** Failures the ADR-315 step already has a sentence for in every language. */
export const LINK_REPLY_BY_ERROR: ReadonlyMap<string, LinkReplyKey> = new Map<string, LinkReplyKey>(
  [
    [FileErrorCode.SOURCE_MISSING, LinkFileResultCode.FILE_NOT_FOUND],
    [FileErrorCode.EXPIRED, LinkFileResultCode.FILE_NOT_FOUND],
    [FileErrorCode.SCAN_REFUSED, LinkFileResultCode.REFUSED],
    [FileErrorCode.REFUSED_UNSAFE, LinkFileResultCode.REFUSED],
    [FileErrorCode.SCANNER_UNAVAILABLE, LinkFileResultCode.SCANNER_UNAVAILABLE],
    [FileErrorCode.LIMIT_EXCEEDED, LinkFileResultCode.TOO_LARGE],
  ],
);

export const REPLY_BY_ERROR: ReadonlyMap<string, FileTurnReplyKey> = new Map<
  string,
  FileTurnReplyKey
>([
  [FileErrorCode.PLAN_LIMIT, 'planLimit'],
  [FileErrorCode.SOURCE_CORRUPT, 'unreadable'],
  [FileErrorCode.BUSY, 'busy'],
  [FileErrorCode.TIMEOUT, 'timeout'],
  [FileErrorCode.ENGINE_UNAVAILABLE, 'unavailable'],
  [FileErrorCode.PROTECTED_CONTENT, 'protected'],
  [FileErrorCode.PASSWORD_REQUIRED, 'askPassword'],
  [FileErrorCode.WRONG_PASSWORD, 'wrongPassword'],
  // Trying again changes nothing here; the card under the reply has the exact reason.
  [FileErrorCode.UNSUPPORTED_FORMAT, 'cannotDo'],
  [FileErrorCode.UNSUPPORTED_SOURCE, 'cannotDo'],
  [FileErrorCode.XFA_FORM, 'cannotDo'],
  [FileErrorCode.NO_SUBTITLE_TRACK, 'cannotDo'],
  [FileErrorCode.TARGET_SIZE_UNREACHABLE, 'tooSmall'],
  [FileErrorCode.NO_AUDIO_TRACK, 'noSound'],
]);

export const ASK_KEYS: ReadonlyMap<FileMissing, FileTurnReplyKey> = new Map<
  FileMissing,
  FileTurnReplyKey
>([
  [FileMissing.SOURCE, 'askSource'],
  [FileMissing.FORMAT, 'askFormat'],
  [FileMissing.CONTENT, 'askContent'],
  [FileMissing.VALUE, 'askValue'],
]);

// invariant(wire): likely types named in one refusal; the whole list is noise.
export const OFFERED_CHOICES = 6;

// invariant(security): how much of a stranger's text one summary may carry to a model.
export const SUMMARY_SOURCE_MAX_CHARS = 24_000;
// invariant(security): the longest summary shown under a file.
export const SUMMARY_MAX_CHARS = 1_500;

/** Material inside a message: a fenced block. */
export const PASTED_FENCE = /```[\w+#.-]*\n([\s\S]*?)\n?```/u;
