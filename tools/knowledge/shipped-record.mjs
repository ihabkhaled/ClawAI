#!/usr/bin/env node
// The standing record of what shipped and whether it is documented (rules/63). Built from git, never by hand.
//
//   npm run record                      totals and the latest changes, read live from git
//   npm run record -- --find=<words>    "is it documented?" for matching subjects or doc paths
//   npm run record -- --write           regenerate docs/changes/shipped-record.md (release.yml does this)
//
// "Documented" means the commit itself changed a written document: QA evidence and generated files do not count.
// --agent-repo=<dir> names a checkout of the coding agent; without one its committed rows are kept as they are.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { git } from '../lib/git.mjs';
import { dropHookGitEnv } from '../lib/hook-git-env.mjs';
import { REPO_ROOT, isMain } from '../lib/repo.mjs';

import { parseDocsTrailers } from './docs-impact.mjs';

export const RECORD_PATH = 'docs/changes/shipped-record.md';
export const SINCE = '2026-12-20';
const APP = 'app';
const AGENT = 'agent';
const AGENT_DIR = 'apps/claw-coding-agent';
const MAX_PATHS = 4;
const LATEST = 10;
const NOT_A_DOC =
  /^(?:\.ai\/|wiki\/|docs\/qa-evidence\/|(?:CODEX|GEMINI|DEEPSEEK|GLM|KIMI|MISTRAL|QWEN)\.md$|(?:apps|packages)\/[^/]+\/AGENTS\.md$)/u;
const ROW = /^- (yes|NO) `(app|agent)` `([0-9a-f]+)` (.*) \| docs: (.*)$/u;

export function isDocPath(file) {
  return file.endsWith('.md') && file !== RECORD_PATH && !NOT_A_DOC.test(file);
}

function toRow(repo, date, sha, message, files) {
  const docs = files.filter(isDocPath);
  const subject = message.split('\n')[0].trim();
  const reason = parseDocsTrailers(message).find((trailer) => trailer.kind === 'none')?.reason;
  let detail = reason ? `none (${reason})` : 'none';
  if (docs.length > 0) {
    const rest = docs.length - MAX_PATHS;
    detail = docs.slice(0, MAX_PATHS).join(', ') + (rest > 0 ? `, +${rest} more` : '');
  }
  return { repo, date, sha, subject, documented: docs.length > 0, detail };
}

/** Every shipped commit of `ref` in `dir` since `since`, newest first. Releases and merges are not changes. */
export function readRows(dir, repo, { ref = 'HEAD', since = SINCE } = {}) {
  const log = git(
    [
      '-c',
      'core.quotepath=off',
      'log',
      ref,
      '--no-merges',
      '--no-renames',
      '--name-only',
      `--since-as-filter=${since}T00:00:00Z`,
      '--format=%x01%h%x02%cs%x02%B%x02',
      '--abbrev=10',
    ],
    { cwd: dir },
  );
  return log
    .split('\x01')
    .filter(Boolean)
    .map((entry) => {
      const [sha, date, message, names = ''] = entry.split('\x02');
      return toRow(
        repo,
        date,
        sha,
        message.replaceAll('\r', ''),
        names.split('\n').filter(Boolean),
      );
    })
    .filter((row) => !row.subject.startsWith('chore(release)'));
}

/** Rows already in the committed record, so a run without the coding agent does not lose its history. */
export function parseRecord(text) {
  let date = '';
  const rows = [];
  for (const line of text.split(/\r?\n/u)) {
    if (line.startsWith('## ')) date = line.slice(3).trim();
    const found = ROW.exec(line);
    if (!found) continue;
    const [, state, repo, sha, subject, detail] = found;
    rows.push({ repo, date, sha, subject, documented: state === 'yes', detail });
  }
  return rows;
}

export function formatRow(row) {
  return `- ${row.documented ? 'yes' : 'NO'} \`${row.repo}\` \`${row.sha}\` ${row.subject} | docs: ${row.detail}`;
}

function totals(rows) {
  const missing = rows.filter((row) => !row.documented).length;
  return `${rows.length} changes since ${SINCE}: ${rows.length - missing} documented, ${missing} with no document.`;
}

export function renderRecord(rows) {
  const sorted = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const lines = [
    '# Shipped record: what was built, and is it documented',
    '',
    'Generated from git by `npm run record -- --write` (release.yml runs it). Never edit it by hand.',
    'One row per commit. `app` is this repository, `agent` the coding agent. "yes" means the commit changed a written',
    'document (QA evidence and generated files do not count). Rule: [rules/63](../../rules/63-docs-move-with-code.md).',
    'Newer than this file: `npm run record`.',
    '',
    totals(sorted),
  ];
  let date = '';
  for (const row of sorted) {
    if (row.date !== date) {
      date = row.date;
      lines.push('', `## ${date}`, '');
    }
    lines.push(formatRow(row));
  }
  return `${lines.join('\n')}\n`;
}

/** Rows of both repositories. `agentDir` without a checkout keeps the rows the record already has. */
export function collectRows({ root = REPO_ROOT, agentDir } = {}) {
  if (git(['rev-parse', '--is-shallow-repository'], { cwd: root }) === 'true') {
    throw new Error('this clone is shallow: the record would lose history');
  }
  const rows = readRows(root, APP);
  const agent = agentDir ?? path.join(root, AGENT_DIR);
  if (existsSync(path.join(agent, '.git'))) {
    let ref = 'origin/main';
    try {
      git(['rev-parse', '--verify', '--quiet', ref], { cwd: agent });
    } catch {
      ref = 'HEAD';
    }
    return [...rows, ...readRows(agent, AGENT, { ref })];
  }
  const file = path.join(root, RECORD_PATH);
  const kept = existsSync(file) ? parseRecord(readFileSync(file, 'utf8')) : [];
  return [...rows, ...kept.filter((row) => row.repo === AGENT)];
}

export function findRows(rows, words) {
  const wanted = words.toLowerCase().split(/\s+/u).filter(Boolean);
  return rows.filter((row) => {
    const text = `${row.subject} ${row.detail}`.toLowerCase();
    return wanted.every((word) => text.includes(word));
  });
}

function main() {
  dropHookGitEnv();
  const { values } = parseArgs({
    options: {
      write: { type: 'boolean' },
      find: { type: 'string' },
      'agent-repo': { type: 'string' },
    },
  });
  const rows = collectRows({ agentDir: values['agent-repo'] });
  if (values.write) {
    const file = path.join(REPO_ROOT, RECORD_PATH);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, renderRecord(rows));
    console.log(`${RECORD_PATH}: ${totals(rows)}`);
    return;
  }
  const sorted = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const shown = values.find ? findRows(sorted, values.find) : sorted.slice(0, LATEST);
  console.log(totals(sorted));
  for (const row of shown) console.log(`${row.date} ${formatRow(row).slice(2)}`);
  if (values.find && shown.length === 0) console.log(`Nothing shipped matches "${values.find}".`);
}

if (isMain(import.meta.url)) main();
