import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { caseInput, loadAdapter, predict } from '../run.mjs';
import { formatReport, gateFailures, isShortRequest, scoreCases } from '../score.mjs';

const runner = fileURLToPath(new URL('../run.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [runner, ...args], { encoding: 'utf8' });
const row = (id, expectedAction, expectedError = null) => ({
  id,
  lang: 'ar-EG',
  request: 'هاتها mp3',
  inputKind: 'previous_file',
  inputFormats: ['mp4'],
  fixture: null,
  expectedAction,
  outputFormats: expectedAction === 'convert' ? ['mp3'] : [],
  mustNot: [],
  expectedError,
});
const rows = [
  row('a', 'answer_only'),
  row('b', 'convert'),
  row('c', 'convert', 'LIMIT_EXCEEDED'),
  row('d', 'refuse', 'REFUSED_UNSAFE'),
];

test('false file creation is separate from accuracy', () => {
  const report = scoreCases(
    rows,
    new Map([
      ['a', { action: 'file' }],
      ['b', { action: 'convert', outputFormats: ['mp3'], fileCreated: true }],
      ['c', { action: 'convert', errorCode: 'LIMIT_EXCEEDED', fileCreated: true }],
      ['d', { action: 'refuse' }],
    ]),
  );
  assert.deepEqual(report.total.falseIntent, ['a']);
  assert.deepEqual(report.total.falseFiles, ['c']);
  assert.deepEqual(report.total.missed, []);
  assert.deepEqual(report.total.action, { ok: 3, total: 3 });
  assert.equal(gateFailures(report).length, 2);
  assert.match(formatReport(report), /^FALSE FILE CREATION/u);
});

test('missing, junk and throwing answers are never a pass', async () => {
  const report = scoreCases(rows, new Map([['a', { action: 'DROP TABLE' }]]));
  assert.equal(report.unscored.length, rows.length);
  assert.ok(gateFailures(report).length > 0);
  const predictions = await predict([rows[0]], () => {
    throw new Error('model down');
  });
  assert.equal(predictions.size, 0);
});

test('a classifier never sees the expected values', () => {
  assert.equal('expectedAction' in caseInput(rows[0]), false);
  assert.equal('expectedError' in caseInput(rows[0]), false);
});

test('short requests are recognised without spaces too', () => {
  assert.equal(isShortRequest('转成PDF'), true);
  assert.equal(isShortRequest('please write me a long report about the sea'), false);
});

test('fallback mode reads the product detector on multilingual and hostile input', async () => {
  const classify = await loadAdapter('routing-fallback');
  assert.equal(classify({ request: 'اعمل لي ملف PDF' }).action, 'file');
  assert.equal(classify({ request: 'what is a pdf?' }).action, 'no_file');
  assert.equal(classify({ request: `${'.'.repeat(100_000)}‮\u0000` }).action, 'no_file');
});

test('the command line: validate, gate, and bad input', () => {
  assert.equal(run('--validate').status, 0);
  assert.equal(run('--adapter=never-file').status, 0);
  assert.equal(run('--adapter=never-file', '--gate').status, 0);
  assert.equal(run('--adapter=missing.mjs').status, 2);
  assert.equal(run('--nonsense').status, 2);
  const dir = mkdtempSync(path.join(tmpdir(), 'file-cases-'));
  try {
    writeFileSync(path.join(dir, 'bad.jsonl'), '{not json\n');
    assert.equal(run(`--cases=${dir}`).status, 2);
    writeFileSync(path.join(dir, 'bad.jsonl'), '');
    assert.equal(run(`--cases=${dir}`).status, 2);
    writeFileSync(path.join(dir, 'none.txt'), '');
    assert.equal(run(`--predictions=${path.join(dir, 'none.txt')}`, '--gate').status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
