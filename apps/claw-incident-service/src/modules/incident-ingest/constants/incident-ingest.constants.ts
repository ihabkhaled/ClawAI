import { IncidentQuarantineReason } from '../../incidents/enums/incident-stored.enum';

/** The reason stored when an event has several, most serious first. */
export const QUARANTINE_REASON_ORDER: readonly IncidentQuarantineReason[] = [
  IncidentQuarantineReason.SANITIZER_FAILED,
  IncidentQuarantineReason.SECRET_DETECTED,
  IncidentQuarantineReason.ACTION_REQUEST,
  IncidentQuarantineReason.HIDDEN_CONTENT,
  IncidentQuarantineReason.ENCODED_BLOB,
  IncidentQuarantineReason.CODE_OR_PROMPT_CONTENT,
  IncidentQuarantineReason.UNCORROBORATED,
];

/** JSON key names refused at every depth. A `$` start and a dot are refused by rule, not by name. */
export const FORBIDDEN_JSON_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);
export const OPERATOR_KEY_PREFIX = '$';
export const NESTED_KEY_SEPARATOR = '.';
export const JSON_OPENERS: ReadonlySet<string> = new Set(['{', '[']);
export const JSON_CLOSERS: ReadonlySet<string> = new Set(['}', ']']);
export const JSON_SPACES: ReadonlySet<string> = new Set([' ', '\t', '\n', '\r']);
export const NUL_CHARACTER = '\u0000';
export const LONE_SURROGATE = /\p{Cs}/u;

/** What an address budget counts under when the socket has already gone. */
export const UNKNOWN_ADDRESS = 'unknown';
/** Budget subject of a request whose key is missing, unknown or revoked: per account, so it cannot use up a real key. */
export const UNREGISTERED_SUBJECT_PREFIX = 'unregistered:';

/** The only `Content-Encoding` accepted besides none. */
export const IDENTITY_ENCODING = 'identity';

// invariant(unit): conversions between the units of the settings and of the clock
export const MS_PER_SECOND = 1000;
// invariant(unit): milliseconds in a day
export const MS_PER_DAY = 86_400_000;

/** `major.minor.patch`, without a pre-release or build part. */
export const CORE_VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}/u;
export const UNKNOWN_VERSION = '0.0.0';
