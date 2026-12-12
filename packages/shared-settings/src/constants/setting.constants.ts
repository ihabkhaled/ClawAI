import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingType } from '../enums/setting-definition.enum';
import { SettingRelationOperator } from '../enums/setting-relation-operator.enum';

/** A scope is the first dot-separated part of a key: `highlights`, `live-video`. */
export const SETTING_SCOPE_PATTERN = /^[a-z][a-z0-9-]{0,31}$/u;
/** Every part after the scope: `maxClips`, `clip_min`. */
export const SETTING_NAME_SEGMENT_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/u;
export const SETTING_KEY_MAX_LENGTH = 128;
// invariant(wire): the key format is shared by the settings table, the admin API and every service reader
export const SETTING_KEY_MAX_SEGMENTS = 4;

/** Model ids seen in the wild: `gemini-2.5-pro`, `models/x`, `us.anthropic.claude-x:0`, `org/model@v1`. */
export const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/u;
export const MODEL_ID_MAX_LENGTH = 200;

/** Longest integer text accepted; stops a hostile megabyte of digits from reaching BigInt. */
export const INTEGER_TEXT_MAX_LENGTH = 40;
export const INTEGER_TEXT_PATTERN = /^-?\d+$/u;
/** Characters a float may be written with; `Number()` then decides whether the text is one. */
export const FLOAT_TEXT_PATTERN = /^[0-9eE.+-]+$/u;
export const FLOAT_TEXT_MAX_LENGTH = 64;

export const SETTING_BOOL_TRUE = 'true';
export const SETTING_BOOL_FALSE = 'false';

export const SETTING_REASON_MIN_LENGTH_DANGEROUS = 10;
export const SETTING_REASON_MAX_LENGTH = 500;
export const SETTING_DESCRIPTION_MAX_LENGTH = 500;

// invariant(db-column): the cache lifetime of the settings table itself cannot be stored in that table; callers override it per reader or per key
export const SETTING_DEFAULT_TTL_SECONDS = 60;
// invariant(unit): one day in seconds, the longest cache lifetime a definition may ask for
export const SETTING_MAX_TTL_SECONDS = 86_400;
/** A cache lifetime is spread by up to this share either way so replicas do not all reload together. */
// invariant(math): the spread that keeps replicas from reloading the table in the same instant
export const SETTING_TTL_JITTER_RATIO = 0.2;
/** After a failed load, wait this long before the next attempt. */
// invariant(db-column): the retry pause after a failed read of the settings table cannot be stored in that table; callers override it per reader
export const SETTING_RETRY_SECONDS = 5;
// invariant(unit): one minute in milliseconds, the promised ceiling on repeated failure log lines
export const SETTING_FAILURE_LOG_INTERVAL_MS = 60_000;
export const MILLISECONDS_PER_SECOND = 1000;

// invariant(wire): the default page size of a history listing in the admin API
export const SETTING_HISTORY_DEFAULT_LIMIT = 50;

export const SETTING_METRIC_STALE_SECONDS = 'settings_stale_seconds';
export const SETTING_METRIC_INVALID = 'settings_invalid';
export const SETTING_METRIC_LOAD_FAILURES = 'settings_load_failures';

/** Types that have a numeric range and so a min and a max. */
export const RANGED_SETTING_TYPES: ReadonlySet<SettingType> = new Set([
  SettingType.Int,
  SettingType.Bigint,
  SettingType.Float,
  SettingType.DurationS,
  SettingType.MicroUsd,
]);

/** Types held as a JS number that must be a whole number. */
export const WHOLE_NUMBER_SETTING_TYPES: ReadonlySet<SettingType> = new Set([
  SettingType.Int,
  SettingType.DurationS,
]);

/** Types held as a JS bigint and sent on the wire as a decimal string. */
export const BIGINT_SETTING_TYPES: ReadonlySet<SettingType> = new Set([
  SettingType.Bigint,
  SettingType.MicroUsd,
]);

/** The status a transport layer should answer with for each code. */
export const SETTING_ERROR_STATUS: ReadonlyMap<SettingErrorCode, number> = new Map([
  [SettingErrorCode.OutOfBounds, 400],
  [SettingErrorCode.WrongType, 400],
  [SettingErrorCode.RelationViolated, 400],
  [SettingErrorCode.ReasonRequired, 400],
  [SettingErrorCode.NotPermitted, 403],
  [SettingErrorCode.UnknownKey, 404],
  [SettingErrorCode.VersionConflict, 409],
  [SettingErrorCode.Unavailable, 503],
  [SettingErrorCode.DefinitionInvalid, 500],
]);
export const SETTING_FALLBACK_ERROR_STATUS = 500;

export const SETTING_MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
export const SETTING_MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

export const SETTING_OPERATOR_TEXT: Readonly<Record<SettingRelationOperator, string>> = {
  [SettingRelationOperator.LessOrEqual]: '<=',
  [SettingRelationOperator.Less]: '<',
  [SettingRelationOperator.GreaterOrEqual]: '>=',
  [SettingRelationOperator.Greater]: '>',
};
