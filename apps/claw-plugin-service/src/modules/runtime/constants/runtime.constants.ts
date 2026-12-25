import type { ValidationLimits } from '../../installs/types/settings-validation.types';

export const CALL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$/;
export const SURFACE_PATTERN = /^[a-z][a-z0-9:_-]{0,39}$/;
export const ID_FIELD_MAX = 100;

/** Tool arguments are model-written and can be long (a document body); settings cannot. */
export const TOOL_ARGUMENT_LIMITS: ValidationLimits = {
  maxBytes: 32_768,
  maxDepth: 6,
  maxArrayItems: 500,
  maxStringLength: 16_000,
};

export const ARGS_PREVIEW_MAX = 512;
export const ARGS_PREVIEW_STRING_MAX = 120;
export const ARGS_PREVIEW_MAX_DEPTH = 6;
// invariant(security): list items a consent card shows; the rest is counted on the card, never dropped silently.
export const ARGS_PREVIEW_MAX_ITEMS = 10;
export const REDACTED = '[redacted]';
export const SENSITIVE_KEY_PATTERN = /pass|secret|token|key|auth|credential|cookie|session/i;
export const LONG_TOKEN_PATTERN = /[A-Za-z0-9_-]{32,}/g;
// Object ids of the connected Google apps that are long enough for the long-token rule; names read from each app's
// `tools/list` (2026-12-25). Every shape refuses a dot, a slash and an all-hex value, so a JWT, a Google access or
// refresh token and a hex key stay hidden. Gmail and ClickUp ids are under 32 characters and need no entry.
const DRIVE_ID_PATTERN = /^(?![0-9a-f]+$)[01][A-Za-z0-9_-]{27,127}$/i;
const CALENDAR_EVENT_ID_PATTERN = /^(?![0-9a-f]+(?:_|$))_?[a-v0-9]{5,128}_?[0-9TZ]{0,16}$/;
// base64 of a digit string, so the first character is M, N or O.
const TASKS_ID_PATTERN = /^(?![0-9a-f]+$)[MNO][A-Za-z0-9]{31,127}$/;

// invariant(security): the only argument names the consent card shows despite the two rules above, so a person can
// see what they approve. A name is matched exactly and the whole value must have the identifier's shape.
export const VISIBLE_IDENTIFIER_ARGS: ReadonlyMap<string, RegExp> = new Map([
  ['issueIdOrKey', /^(?:[A-Za-z]\w{1,9}-\d{1,10}|\d{1,18})$/],
  ['issueKey', /^[A-Za-z]\w{1,9}-\d{1,10}$/],
  ['projectIdOrKey', /^(?:[A-Z][A-Z0-9_]{1,9}|\d{1,18})$/],
  ['projectKey', /^[A-Z][A-Z0-9_]{1,9}$/],
  ['cloudId', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i],
  ['fileId', DRIVE_ID_PATTERN],
  ['parentId', DRIVE_ID_PATTERN],
  ['documentId', DRIVE_ID_PATTERN],
  ['spreadsheetId', DRIVE_ID_PATTERN],
  ['destinationSpreadsheetId', DRIVE_ID_PATTERN],
  ['presentationId', DRIVE_ID_PATTERN],
  ['eventId', CALENDAR_EVENT_ID_PATTERN],
  ['taskId', TASKS_ID_PATTERN],
  ['precedingTaskId', TASKS_ID_PATTERN],
  ['taskListId', TASKS_ID_PATTERN],
  ['destinationTaskListId', TASKS_ID_PATTERN],
]);

export const RESULT_FENCE_TAG = 'tool_result';
export const RESULT_FENCE_ESCAPE = /<\s{0,8}\/?\s{0,8}tool_result/gi;
export const UTF8_REPLACEMENT = '�';

export const RATE_WINDOW_MS = 60_000;
export const QUOTA_REQUEST_PREFIX = 'plugin-call:';
export const QUOTA_FEATURE = 'PLUGIN_CALLS';
export const QUOTA_TIMEOUT_MS = 5000;
export const QUOTA_RESERVE_PATH = '/api/v1/internal/quota/features/reserve';
export const QUOTA_SETTLE_PATH = '/api/v1/internal/quota/features/settle';
export const INVOKE_CACHE_CONTROL = 'no-store';

export const WEB_FETCH_MAX_BYTES = 1_000_000;
export const WEB_FETCH_USER_AGENT = 'ClawAI-PluginFetch/1.0';
export const WEB_FETCH_ACCEPT =
  'text/html, text/plain, application/xhtml+xml, application/json;q=0.8, */*;q=0.1';
export const WEB_FETCH_REDIRECTS = 3;
export const WEB_FETCH_PORTS: readonly number[] = [443];

/** After the tool deadline, how long an executor that ignores the abort signal is given before the call is cut off. */
export const HARD_TIMEOUT_GRACE_MS = 1000;

/** How deep a schema is searched for a free-text field. Deeper fields are not looked at, and so count as free text. */
// invariant(security): a fixed search depth keeps the walk bounded on a hostile schema; past it the answer is "free text".
export const SCHEMA_SEARCH_DEPTH = 4;
