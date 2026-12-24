// Turns a research row (mixed shapes) into the case shape of schema.mjs.

const FORMAT_ALIASES = new Map([
  ['jpeg', 'jpg'],
  ['text', 'txt'],
  ['markdown', 'md'],
  ['htm', 'html'],
  ['tif', 'tiff'],
  ['yml', 'yaml'],
  ['tgz', 'tar.gz'],
]);
/** Values that described a format column but are no format. */
const NO_FORMAT = new Set(['none', 'unknown', 'mixed', 'original', 'same as entry', '']);
/** Input values that describe the material, so they become the fixture. */
const SCENARIOS = new Set(['url', 'mixed', 'unknown', 'youtube', 'tiktok', 'spotify', 'x']);
const EXTENSION = /^(?:[a-z0-9]{1,8}|tar\.gz)$/u;

const canonical = (token) => FORMAT_ALIASES.get(token) ?? token;

function inputShape(value) {
  if (value === null || value === 'none') return { inputFormats: [], fixture: null };
  const parts = value.split(/[,+]/u).map((part) => canonical(part.trim()));
  const formats = parts.every((part) => EXTENSION.test(part) && !SCENARIOS.has(part));
  return formats ? { inputFormats: parts, fixture: null } : { inputFormats: [], fixture: value };
}

function outputShape(value) {
  if (value === null || NO_FORMAT.has(value)) return [];
  if (value === 'split zip') return ['zip'];
  return value.split(',').map((part) => canonical(part.trim()));
}

export function normaliseRow(id, raw, override = {}) {
  const action = override.expectedAction ?? raw.expectedAction;
  const { deferred } = override;
  return {
    id,
    lang: raw.lang,
    request: raw.request,
    inputKind: raw.inputKind,
    ...inputShape(raw.inputFormat),
    expectedAction: action,
    outputFormats: override.outputFormats ?? outputShape(raw.outputFormat),
    mustNot: override.mustNot ?? [raw.mustNot].flat(),
    expectedError: override.expectedError ?? null,
    ...(deferred && { deferred }),
  };
}
