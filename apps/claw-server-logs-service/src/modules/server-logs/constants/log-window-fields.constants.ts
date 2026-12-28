import { z } from 'zod';

/**
 * The shapes the window read may return. It is an allowlist: a value that does
 * not match its shape in full is left out. Every repeat is bounded.
 */

export const WINDOW_LEVELS: ReadonlySet<string> = new Set([
  'TRACE',
  'DEBUG',
  'INFO',
  'WARN',
  'ERROR',
  'FATAL',
]);
export const WINDOW_UNKNOWN_LEVEL = 'UNKNOWN';
export const WINDOW_METHODS: ReadonlySet<string> = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
]);

/** A route word or `v1`; any other path segment may be a token and is masked. */
// eslint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded or separator-led
export const ROUTE_WORD_PATTERN = /^(?:v\d{1,2}|[a-z]{1,16}(?:-[a-z]{1,16}){0,4})$/u;
/** Everything after one of these segments is masked, words included. */
export const ROUTE_SENSITIVE_SEGMENTS: ReadonlySet<string> = new Set([
  'activate',
  'confirm',
  'invitation',
  'invitations',
  'invite',
  'magic-link',
  'media',
  'password-reset',
  'reset',
  'reset-password',
  'session',
  'sessions',
  'share',
  'shares',
  'token',
  'tokens',
  'unsubscribe',
  'verify',
  'verify-email',
]);
export const ROUTE_MASK = ':id';
// invariant(security): a longer path is cut after this many segments
export const ROUTE_MAX_SEGMENTS = 12;

/** A UUID, nginx's 32 hex `$request_id`, or `req-<short id>`. */
export const REQUEST_ID_PATTERN =
  // eslint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded or separator-led
  /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|req-[a-z0-9]{1,32})$/iu;
/** A cuid, a UUID or a Mongo ObjectId. */
export const USER_ID_PATTERN =
  // eslint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded or separator-led
  /^(?:c[a-z0-9]{20,31}|[0-9a-f]{24}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/u;
export const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{1,31}$/u;
// invariant(wire): the longest e-mail address the mail standard allows
export const EMAIL_MAX_CHARS = 254;
export const EMAIL_SCHEMA = z.email().max(EMAIL_MAX_CHARS);

/** `errorCode`: upper-case words joined by `_`, or a Prisma `P2002`. */
// eslint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded or separator-led
export const ERROR_CODE_PATTERN = /^(?:[A-Z]{1,24}(?:_[A-Z0-9]{1,24}){1,6}|P\d{4})$/u;
/** The only words ever copied out of a line's text. */
export const KNOWN_LINE_CODE_PATTERN =
  /\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|EHOSTUNREACH|ENOSPC|ENOMEM|PASSWORD_CHANGE_REQUIRED)\b/u;

export const DATABASE_SERVICE_PREFIX = 'pg-';
/**
 * The head of a Postgres statement entry, timestamp and process ID included.
 * Any other line (errors, details, continuations) has no statement shape.
 */
export const PG_STATEMENT_HEAD_PATTERN =
  // eslint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded or separator-led
  /^\d{4}-\d{2}-\d{2} [\d:.]{8,15} \S{1,10} \[\d+\] (?:\S{1,64} )?(?:STATEMENT:|LOG:\s{1,4}(?:duration: [\d.]{1,20} ms\s{1,4})?(?:statement:|execute [^:\s]{1,64}:))\s{1,4}/u;
/**
 * One SQL token: space, a plain string, an identifier, a number or parameter,
 * or punctuation. Comments, `$$`, backslashes and open quotes match nothing,
 * and reading stops there.
 */
export const SQL_TOKEN_PATTERN =
  // eslint-disable-next-line security/detect-unsafe-regex -- each repeat has one way to match
  /\s+|'(?:[^'\\]|'')*'|"[A-Za-z_]\w{0,62}"|[A-Za-z_]\w{0,62}|\$?\d+|(?!--|\/\*)[(),.;*=<>+\-/!:%|[\]]/guy;
export const SQL_IDENTIFIER_PATTERN = /^"?([A-Za-z_]\w{0,62})"?$/u;
export const SQL_VERBS: ReadonlySet<string> = new Set([
  'ALTER',
  'ANALYZE',
  'BEGIN',
  'COMMIT',
  'COPY',
  'CREATE',
  'DELETE',
  'DROP',
  'INSERT',
  'ROLLBACK',
  'SELECT',
  'TRUNCATE',
  'UPDATE',
  'VACUUM',
  'WITH',
]);
/** The word after one of these names a table. */
export const SQL_TABLE_KEYWORDS: ReadonlySet<string> = new Set([
  'from',
  'into',
  'join',
  'table',
  'update',
]);
export const SQL_SKIPPED_WORDS: ReadonlySet<string> = new Set(['exists', 'if', 'not', 'only']);
export const SQL_NON_TABLE_WORDS: ReadonlySet<string> = new Set([
  'lateral',
  'nowait',
  'of',
  'select',
  'set',
  'skip',
  'stdin',
  'unnest',
]);
// invariant(security): most table names one statement shape returns
export const SQL_MAX_TABLES = 8;

export const NGINX_SERVICE_NAME = 'nginx';
/** `$status` right after the quoted request in every nginx access format. */
export const NGINX_STATUS_PATTERN = /^ (\d{3}) /u;
