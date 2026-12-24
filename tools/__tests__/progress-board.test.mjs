import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { bar, renderBoard, resolveTask, stepFromLog, stepOf } from '../progress/board.mjs';

const dir = mkdtempSync(path.join(os.tmpdir(), 'progress-board-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const TOOL = path.resolve(import.meta.dirname, '../progress/board.mjs');

const call = (name, input = {}) =>
  JSON.stringify({ message: { role: 'assistant', content: [{ type: 'tool_use', name, input }] } });
const save = (name, text) => {
  const file = path.join(dir, name);
  writeFileSync(file, text);
  return file;
};

test('a log proves the furthest step the agent really reached', () => {
  const read = call('Read');
  const write = call('Write');
  const run = call('Bash', { command: 'node node_modules/vitest/vitest.mjs run a.test.ts' });
  const lint = call('Bash', { command: 'node node_modules/eslint/bin/eslint.js a.ts' });
  assert.equal(stepFromLog(''), 'waiting');
  assert.equal(stepFromLog(read), 'started');
  assert.equal(stepFromLog([read, write].join('\n')), 'writing');
  assert.equal(stepFromLog([write, run].join('\n')), 'testing');
  assert.equal(stepFromLog([write, run, lint, write].join('\n')), 'checking');
  assert.equal(stepFromLog([write, lint].join('\n')), 'writing');
});

test('words in a prompt or a result, and a half-written line, prove nothing', () => {
  const prompt = JSON.stringify({ message: { role: 'user', content: 'run vitest, then eslint' } });
  assert.equal(stepFromLog(`${prompt}\n{"message":{"role":"assi`), 'waiting');
});

test('a report finishes a task only when it is newer than the start of the board', () => {
  const report = save('r.md', 'done');
  utimesSync(report, new Date('2026-01-01'), new Date('2026-01-01'));
  assert.equal(stepOf({ name: 'a', report }, { since: '2025-12-31T00:00:00Z' }), 'finished');
  assert.equal(stepOf({ name: 'a', report }, { since: '2026-01-02T00:00:00Z' }), 'waiting');
});

test('a parent is the average of its direct parts, so an unstarted phase weighs as much as a big one, and never 100 while one is open', () => {
  const almost = Array.from({ length: 400 }, (_, i) => ({ name: `t${i}`, step: 'finished' }));
  const parent = resolveTask({ name: 'p', tasks: [...almost, { name: 'last', step: 'checking' }] });
  assert.equal(parent.percent, 99);
  const nested = resolveTask({
    name: 'p',
    tasks: [
      { name: 'x', step: 'finished' },
      {
        name: 'y',
        tasks: [
          { name: 'y1', step: 'waiting' },
          { name: 'y2', step: 'waiting' },
        ],
      },
    ],
  });
  assert.deepEqual([nested.percent, nested.done, nested.total], [50, 1, 3]);
});

test('an unknown step, a task without a name and an empty board are errors', () => {
  assert.throws(() => resolveTask({ name: 'a', step: 'nearly' }), /unknown step/);
  assert.throws(() => resolveTask({ step: 'waiting' }), /needs a name/);
  assert.throws(() => renderBoard({ tasks: [] }), /no tasks/);
});

test('the board shows groups, then every sub-task with --detail, and names what blocks', () => {
  const board = {
    title: 'TASKS',
    note: 'Not released.',
    tasks: [
      {
        name: 'Chat',
        tasks: [
          { name: 'Buttons', step: 'finished' },
          { name: 'Texts', step: 'writing', blocked: 'a code' },
        ],
      },
    ],
  };
  const short = renderBoard(board).text;
  assert.match(short, /^1 of 2 finished, 1 left\. Not released\./);
  assert.match(short, /ALL TASKS\s+██████░░░░\s+65%\s+1 of 2 finished/);
  assert.doesNotMatch(short, /Buttons/);
  const full = renderBoard(board, { detail: true }).text;
  assert.match(full, / {4}Buttons\s+█{10} 100%\s+finished/);
  assert.match(full, / {4}Texts\s+███░{7}\s+30%\s+blocked: a code/);
  assert.equal(bar(0), '░'.repeat(10));
});

test('the command prints once, writes the file, and watch stops when all is finished', () => {
  const file = save('b.json', JSON.stringify({ tasks: [{ name: 'One', step: 'finished' }] }));
  const out = path.join(dir, 'b.md');
  const text = execFileSync(process.execPath, [TOOL, file, '--watch', '--out', out], {
    encoding: 'utf8',
    timeout: 20_000,
  });
  assert.match(text, /1 of 1 finished, 0 left/);
  assert.match(readFileSync(out, 'utf8'), /One\s+█{10} 100%/);
  assert.equal(spawnSync(process.execPath, [TOOL]).status, 2);
  assert.equal(spawnSync(process.execPath, [TOOL, file, '--every', '1']).status, 2);
  assert.equal(spawnSync(process.execPath, [TOOL, path.join(dir, 'none.json')]).status, 1);
});
