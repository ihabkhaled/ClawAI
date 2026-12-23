// The one shape of a file case. The action and error lists mirror
// packages/shared-types/src/file; __tests__/schema.test.mjs fails when they drift.

export const ACTIONS = [
  'answer_only',
  'create',
  'convert',
  'edit',
  'fetch',
  'archive',
  'search_files',
  'delete_files',
  'send_file',
  'ask',
  'refuse',
];

export const FILE_ACTIONS = new Set(['create', 'convert', 'edit', 'fetch', 'archive']);

export const INPUT_KINDS = new Set(['attachment', 'none', 'previous_file', 'link', 'pasted_text']);

export const ERROR_CODES = new Set([
  'UNSUPPORTED_FORMAT',
  'UNSUPPORTED_SOURCE',
  'SOURCE_MISSING',
  'NOT_READY',
  'EXPIRED',
  'SOURCE_CORRUPT',
  'PASSWORD_REQUIRED',
  'WRONG_PASSWORD',
  'PROTECTED_CONTENT',
  'LIMIT_EXCEEDED',
  'PLAN_LIMIT',
  'CREDIT',
  'VERIFY_FAILED',
  'SCAN_REFUSED',
  'SCANNER_UNAVAILABLE',
  'TIMEOUT',
  'BUSY',
  'ENGINE_UNAVAILABLE',
  'REFUSED_UNSAFE',
  'LINK_IS_A_PAGE',
  'BLOCKED_BY_SITE',
  'BLOCKED_ADDRESS',
  'UNREACHABLE',
  'CONVERSION_FAILED',
  'STORAGE_FAILED',
  'PARTIAL',
  'NO_AUDIO_TRACK',
  'NO_SUBTITLE_TRACK',
  'TARGET_SIZE_UNREACHABLE',
  'XFA_FORM',
  'NEEDS_CONFIRM',
]);

const KEYS = new Set([
  'id',
  'lang',
  'request',
  'inputKind',
  'inputFormats',
  'fixture',
  'expectedAction',
  'outputFormats',
  'mustNot',
  'expectedError',
  'deferred',
]);

const EXTENSION = /^(?:[a-z0-9]{1,8}|tar\.gz|same)$/u;
const BANNED_FORMATS = new Set([
  'none',
  'jpeg',
  'text',
  'markdown',
  'original',
  'mixed',
  'unknown',
]);

const isText = (value) => typeof value === 'string' && value.trim().length > 0;
const isFormatList = (value) =>
  Array.isArray(value) && value.every((item) => EXTENSION.test(item) && !BANNED_FORMATS.has(item));

/** A row expects a file only for a file action that no error stops. */
export function expectsFile(row) {
  return FILE_ACTIONS.has(row.expectedAction) && row.expectedError === null;
}

/** Problems with one row; an empty list means it is valid. */
export function validateCase(row) {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return ['not an object'];
  const problems = [];
  const need = (ok, what) => {
    if (!ok) problems.push(what);
  };
  need(
    Object.keys(row).every((key) => KEYS.has(key)),
    'unknown key',
  );
  need(isText(row.id), 'id');
  need(isText(row.lang), 'lang');
  need(isText(row.request), 'request');
  need(INPUT_KINDS.has(row.inputKind), 'inputKind');
  need(isFormatList(row.inputFormats), 'inputFormats');
  need(row.fixture === null || isText(row.fixture), 'fixture');
  need(ACTIONS.includes(row.expectedAction), 'expectedAction');
  need(isFormatList(row.outputFormats), 'outputFormats');
  need(Array.isArray(row.mustNot) && row.mustNot.every(isText), 'mustNot');
  need(row.expectedError === null || ERROR_CODES.has(row.expectedError), 'expectedError');
  need(
    row.expectedAction !== 'refuse' || row.expectedError !== null,
    'refuse without expectedError',
  );
  need(
    !['ask', 'answer_only'].includes(row.expectedAction) || row.expectedError === null,
    'ask/answer_only with expectedError',
  );
  return problems;
}

/** Problems across rows: duplicate ids, and the same input expecting two different outcomes. */
export function validateSet(rows) {
  const problems = [];
  const ids = new Set();
  const seen = new Map();
  for (const row of rows) {
    for (const problem of validateCase(row)) problems.push(`${row?.id}: ${problem}`);
    if (ids.has(row?.id)) problems.push(`${row.id}: duplicate id`);
    ids.add(row?.id);
    const key = JSON.stringify([row?.request, row?.inputKind, row?.inputFormats, row?.fixture]);
    const outcome = JSON.stringify([row?.expectedAction, row?.expectedError]);
    const other = seen.get(key);
    if (other === undefined) seen.set(key, { id: row?.id, outcome });
    else if (other.outcome !== outcome) problems.push(`${row.id}: contradicts ${other.id}`);
  }
  return problems;
}
