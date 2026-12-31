import '../lib/test-git-env.mjs';

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import {
  RECORD_PATH,
  collectRows,
  findRows,
  isDocPath,
  parseRecord,
  readRows,
  renderRecord,
} from '../knowledge/shipped-record.mjs';
import { repoPath } from '../lib/repo.mjs';

const dir = mkdtempSync(path.join(os.tmpdir(), 'shipped-record-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const run = (args, env = {}) =>
  execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });

function commit(files, message, date = '2026-12-21T10:00:00Z') {
  for (const file of files) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), message);
  }
  run(['add', '-A']);
  run(['commit', '-q', '-m', message], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
}

run(['init', '-q']);
run(['config', 'user.email', 'test@example.com']);
run(['config', 'user.name', 'Test']);
run(['config', 'core.autocrlf', 'false']);
commit(['old.ts'], 'feat: before the record starts', '2026-12-01T10:00:00Z');
commit(['a.ts', 'docs/a.md'], 'feat: documented thing | with a pipe\n\nDocs: updated a');
commit(
  ['b.ts', 'docs/qa-evidence/2026-12-22-b.md'],
  'fix: silent thing\n\nDocs: none - no document describes this',
  '2026-12-22T10:00:00Z',
);
commit(['package.json'], 'chore(release): Deployment Release v1.0.0', '2026-12-23T10:00:00Z');

test('only written documents count as documentation', () => {
  assert.ok(isDocPath('docs/a.md'));
  assert.ok(isDocPath('AGENTS.md'));
  for (const file of [
    'a.ts',
    'docs/qa-evidence/x.md',
    '.ai/a.md',
    'CODEX.md',
    'apps/x/AGENTS.md',
    RECORD_PATH,
  ]) {
    assert.ok(!isDocPath(file), file);
  }
});

test('one row per shipped change since the start date, without releases', () => {
  const rows = readRows(dir, 'app');
  assert.deepEqual(
    rows.map((row) => [row.date, row.documented, row.detail]),
    [
      ['2026-12-22', false, 'none (no document describes this)'],
      ['2026-12-21', true, 'docs/a.md'],
    ],
  );
});

test('the record reads back into the same rows and renders the same way again', () => {
  const rows = readRows(dir, 'app');
  const text = renderRecord(rows);
  assert.deepEqual(parseRecord(text), rows);
  assert.equal(renderRecord(parseRecord(text)), text);
});

test('coding agent rows survive a run that has no checkout of it', () => {
  const agentRow = {
    repo: 'agent',
    date: '2026-12-25',
    sha: 'abcdef0123',
    subject: 'feat: kept',
    documented: true,
    detail: 'README.md',
  };
  mkdirSync(path.join(dir, path.dirname(RECORD_PATH)), { recursive: true });
  writeFileSync(path.join(dir, RECORD_PATH), renderRecord([agentRow]));
  const rows = collectRows({ root: dir, agentDir: path.join(dir, 'absent') });
  assert.equal(rows.filter((row) => row.repo === 'agent').length, 1);
  assert.equal(rows.filter((row) => row.repo === 'app').length, 2);
});

test('a question is answered by words from the subject or a doc path', () => {
  const rows = readRows(dir, 'app');
  assert.equal(findRows(rows, 'SILENT thing')[0].documented, false);
  assert.equal(findRows(rows, 'docs/a.md')[0].documented, true);
  assert.equal(findRows(rows, 'nothing like it').length, 0);
});

test('the release regenerates and commits the record, and can never be blocked by it', () => {
  const workflow = readFileSync(repoPath('.github/workflows/release.yml'), 'utf8');
  const script = workflow.split('id: release')[1].split('Publish GitHub release')[0];
  const writes = script.indexOf('node tools/knowledge/shipped-record.mjs --write');
  assert.ok(writes >= 0 && writes < script.indexOf('git commit --quiet'));
  assert.match(script, /git add docs\/changes\/shipped-record\.md/u);
  assert.match(script, /::warning title=shipped record::/u);
});

test('work starts with the record in view', () => {
  assert.match(
    readFileSync(repoPath('.claude/hooks/akinator-reminder.mjs'), 'utf8'),
    /npm run record/u,
  );
});
