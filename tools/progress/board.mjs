#!/usr/bin/env node
// progress:board — one picture of every task, sub-task and agent, with bars.
//
//   npm run progress:board -- <board.json> [--detail] [--watch] [--every 30] [--out board.md]
//
// The step of a task is read from evidence (its report, its agent's activity
// log) or stated by hand; a percentage is always the step's, never a guess.
// --watch redraws until every task is finished and prints only when something
// changed; --out keeps a file up to date for reading in an editor.
// Rule: rules/79-every-progress-answer-shows-the-board.md
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { isMain } from '../lib/repo.mjs';

export const STEPS = {
  waiting: 0,
  started: 10,
  writing: 30,
  testing: 50,
  checking: 70,
  finished: 100,
};
const STEP_ORDER = Object.keys(STEPS);
const LEGEND = 'Bars show the step reached, not the time left.';
const BAR_WIDTH = 10;
const DEFAULT_EVERY_SECONDS = 30;
const MIN_EVERY_SECONDS = 5;

const TEST_COMMAND = /\bvitest\b|\bnode --test\b|\bplaywright\b|\bpytest\b/;
const CHECK_COMMAND = /\beslint\b|\bprettier\b|\btsc\b|lint-files/;
const WRITE_TOOLS = new Set(['Write', 'Edit', 'NotebookEdit']);

function later(a, b) {
  return STEP_ORDER.indexOf(a) >= STEP_ORDER.indexOf(b) ? a : b;
}

/** The furthest step an agent's activity log (JSON lines) proves. Reads tool calls only, never their text results. */
export function stepFromLog(text) {
  let step = 'waiting';
  for (const line of text.split('\n')) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // blank, or a last line still being written
    }
    const content = entry?.message?.role === 'assistant' ? entry.message.content : undefined;
    if (!Array.isArray(content)) continue;
    step = later(step, 'started');
    for (const block of content) {
      if (block?.type !== 'tool_use') continue;
      if (WRITE_TOOLS.has(block.name)) step = later(step, 'writing');
      const command = typeof block.input?.command === 'string' ? block.input.command : '';
      if (TEST_COMMAND.test(command)) step = later(step, 'testing');
      if (CHECK_COMMAND.test(command) && step === 'testing') step = 'checking';
    }
  }
  return step;
}

function isFresh(file, since) {
  if (!existsSync(file)) return false;
  return since === undefined || statSync(file).mtimeMs >= Date.parse(since);
}

/** A task's own step: stated by hand, or proven by its report or its log. */
export function stepOf(task, { since, base = '.' } = {}) {
  if (task.step !== undefined) {
    if (!(task.step in STEPS)) throw new Error(`"${task.name}": unknown step "${task.step}"`);
    return task.step;
  }
  if (task.report && isFresh(path.resolve(base, task.report), since)) return 'finished';
  const log = task.log ? path.resolve(base, task.log) : undefined;
  return log && existsSync(log) ? stepFromLog(readFileSync(log, 'utf8')) : 'waiting';
}

/** Every task becomes { name, percent, step, blocked, done, total, children }; a parent is the average of its parts. */
export function resolveTask(task, options) {
  if (!task?.name) throw new Error('every task needs a name');
  const children = (task.tasks ?? []).map((child) => resolveTask(child, options));
  if (children.length === 0) {
    const step = stepOf(task, options);
    const done = step === 'finished' ? 1 : 0;
    return {
      name: task.name,
      step,
      blocked: task.blocked,
      percent: STEPS[step],
      done,
      total: 1,
      children,
    };
  }
  const total = children.reduce((sum, child) => sum + child.total, 0);
  const done = children.reduce((sum, child) => sum + child.done, 0);
  const exact = children.reduce((sum, child) => sum + child.percent, 0) / children.length;
  // Never round an unfinished parent up to 100.
  const percent = done === total ? 100 : Math.min(99, Math.round(exact));
  return { name: task.name, blocked: task.blocked, percent, done, total, children };
}

export function bar(percent) {
  const full = Math.floor((percent / 100) * BAR_WIDTH);
  return '█'.repeat(full) + '░'.repeat(BAR_WIDTH - full);
}

function rowsOf(node, depth, detail) {
  const rows = [{ node, label: '  '.repeat(depth) + node.name }];
  if (depth > 0 && !detail) return rows;
  return rows.concat(node.children.flatMap((child) => rowsOf(child, depth + 1, detail)));
}

function noteOf(node) {
  if (node.blocked) return `blocked: ${node.blocked}`;
  return node.children.length > 0 ? `${node.done} of ${node.total} finished` : node.step;
}

/** The board as plain text: a headline, then one bar per row. */
export function renderBoard(board, { detail = false, base } = {}) {
  const root = resolveTask(
    { name: `ALL ${board.title ?? ''}`.trim(), tasks: board.tasks },
    { since: board.since, base },
  );
  if (root.children.length === 0) throw new Error('the board has no tasks');
  const rows = rowsOf(root, 0, detail);
  const width = Math.max(...rows.map((row) => [...row.label].length));
  const lines = rows.map(({ node, label }) => {
    const percent = `${node.percent}%`.padStart(4);
    return `${label.padEnd(width)}  ${bar(node.percent)} ${percent}  ${noteOf(node)}`;
  });
  const left = root.total - root.done;
  const head = `${root.done} of ${root.total} finished, ${left} left.${board.note ? ` ${board.note}` : ''}`;
  return { text: `${head}\n${LEGEND}\n\n${lines.join('\n')}`, finished: left === 0 };
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      detail: { type: 'boolean', default: false },
      watch: { type: 'boolean', default: false },
      every: { type: 'string', default: String(DEFAULT_EVERY_SECONDS) },
      out: { type: 'string' },
    },
  });
  const file = positionals[0];
  const every = Number(values.every);
  if (!file || !(every >= MIN_EVERY_SECONDS)) {
    console.error(
      'usage: progress:board <board.json> [--detail] [--watch] [--every seconds, 5 or more] [--out file]',
    );
    process.exit(2);
  }
  let last = '';
  for (;;) {
    // Read again each time, so tasks can be added while it runs.
    const board = JSON.parse(readFileSync(file, 'utf8'));
    const { text, finished } = renderBoard(board, {
      detail: values.detail,
      base: path.dirname(file),
    });
    if (values.out) {
      const full = renderBoard(board, { detail: true, base: path.dirname(file) }).text;
      writeFileSync(
        values.out,
        `Updated ${new Date().toLocaleTimeString('en-GB')}\n\n\`\`\`text\n${full}\n\`\`\`\n`,
      );
    }
    if (text !== last) console.log(text);
    last = text;
    if (!values.watch || finished) return;
    await pause(every * 1000);
  }
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(`progress:board: ${error.message}`);
    process.exit(1);
  });
}
