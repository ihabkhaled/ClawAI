import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

const HOOK = repoPath('.claude/hooks/progress-board.mjs');
const root = mkdtempSync(path.join(os.tmpdir(), 'board-hook-'));
const sub = path.join(root, 'apps', 'web');
after(() => rmSync(root, { recursive: true, force: true }));

mkdirSync(sub, { recursive: true });
mkdirSync(path.join(root, '.clawai-lab', 'progress'), { recursive: true });
writeFileSync(path.join(sub, 'package.json'), '{"name":"web"}');
writeFileSync(path.join(root, 'package.json'), '{"scripts":{"progress:board": "node draw.mjs"}}');
const board = path.join(root, '.clawai-lab', 'progress', 'board.json');

function hook() {
  const env = { ...process.env };
  delete env.CLAUDE_PROJECT_DIR;
  const result = spawnSync(process.execPath, [HOOK], { cwd: sub, env, encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  return result.stdout;
}

test('a missing board script is one short line', () => {
  assert.match(hook(), /board script was not found/u);
});

test('from a subfolder, without CLAUDE_PROJECT_DIR, the board is drawn', () => {
  writeFileSync(
    path.join(root, 'draw.mjs'),
    "import{readFileSync}from'node:fs';JSON.parse(readFileSync(process.argv[2],'utf8'));console.log('DRAWN');",
  );
  assert.match(hook(), /No board file yet/u);
  writeFileSync(board, '{}');
  assert.match(hook(), /DRAWN/u);
});

test('a broken board is one short line, not a stack trace', () => {
  writeFileSync(board, '{not json');
  const out = hook();
  assert.match(out, /broken and could not be drawn/u);
  assert.doesNotMatch(out, /SyntaxError|\n\s+at /u);
});
