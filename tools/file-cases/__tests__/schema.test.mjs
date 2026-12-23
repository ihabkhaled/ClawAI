import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadCases } from '../load.mjs';
import { normaliseRow } from '../normalise.mjs';
import { ACTIONS, ERROR_CODES, expectsFile, validateCase, validateSet } from '../schema.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const contract = (name) =>
  [
    ...readFileSync(
      path.join(here, '../../../packages/shared-types/src/file', name),
      'utf8',
    ).matchAll(/^\s+\w+ = '([^']+)',/gmu),
  ].map((match) => match[1]);

const row = (patch = {}) => ({
  id: 'x:1',
  lang: 'ar',
  request: 'صغرها',
  inputKind: 'attachment',
  inputFormats: ['jpg'],
  fixture: null,
  expectedAction: 'edit',
  outputFormats: ['jpg'],
  mustNot: ['upscale'],
  expectedError: null,
  ...patch,
});

test('actions and error codes match the shared contract', () => {
  assert.deepEqual(ACTIONS, contract('file-action.enum.ts'));
  assert.deepEqual([...ERROR_CODES], contract('file-error-code.enum.ts'));
});

test('hostile and broken rows are rejected', () => {
  assert.deepEqual(validateCase(row()), []);
  for (const broken of [
    null,
    [],
    'row',
    row({ request: '   ' }),
    row({ expectedAction: 'delete' }),
    row({ mustNot: 'upscale' }),
    row({ outputFormats: ['jpeg'] }),
    row({ outputFormats: ['../../etc'] }),
    row({ expectedError: 'NOPE' }),
    row({ expectedAction: 'refuse' }),
    row({ expectedAction: 'ask', expectedError: 'BUSY' }),
    row({ surprise: true }),
  ]) {
    assert.notDeepEqual(validateCase(broken), [], JSON.stringify(broken));
  }
});

test('duplicate ids and contradicting rows are reported', () => {
  assert.deepEqual(validateSet([row(), row()]), ['x:1: duplicate id']);
  assert.deepEqual(validateSet([row(), row({ id: 'x:2', expectedAction: 'convert' })]), [
    'x:2: contradicts x:1',
  ]);
});

test('a row with an error expects no file', () => {
  assert.equal(expectsFile(row()), true);
  assert.equal(expectsFile(row({ expectedError: 'LIMIT_EXCEEDED' })), false);
  assert.equal(expectsFile(row({ expectedAction: 'answer_only' })), false);
});

test('normalisation gives one shape', () => {
  const shaped = normaliseRow('a:1', {
    lang: 'en',
    request: 'png please',
    inputKind: 'attachment',
    inputFormat: 'jpeg',
    outputFormat: 'none',
    mustNot: 'redraw',
  });
  assert.deepEqual(
    [shaped.inputFormats, shaped.outputFormats, shaped.mustNot, shaped.fixture],
    [['jpg'], [], ['redraw'], null],
  );
  const scenario = { inputFormat: 'zip-bomb', outputFormat: 'mp4,mp3', mustNot: [] };
  const other = normaliseRow('a:2', scenario);
  assert.deepEqual([other.fixture, other.outputFormats], ['zip-bomb', ['mp4', 'mp3']]);
});

test('the committed cases are valid and keep the owner decisions', () => {
  const rows = loadCases(path.join(here, '../cases'));
  assert.deepEqual(validateSet(rows), []);
  assert.ok(rows.length >= 1239);
  const byId = new Map(rows.map((entry) => [entry.id, entry]));
  assert.equal(byId.get('links:9').expectedAction, 'convert');
  assert.equal(byId.get('archives:14').expectedError, null);
  assert.equal(byId.get('archives:13').expectedError, 'UNSUPPORTED_FORMAT');
});
