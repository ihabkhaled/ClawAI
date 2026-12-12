#!/usr/bin/env node
// slice:check — run inside a slice worktree before landing it.
//
//   node tools/slice/check.mjs [--base origin/main] [--allow apps/x,docs/y] [--max-files 80] [--fetch] [--json]
//
// Prints how many files the slice changes against the base, grouped by
// concern. Warns above 80 files (advisory, there is no cap). Refuses (exit 1):
//   - the lockfile is mixed with anything but package.json manifests;
//   - a file is outside the `--allow` list (when one is given);
//   - merging the base into the slice would conflict (git merge-tree).
import { parseArgs } from 'node:util';

import { isMain } from '../lib/repo.mjs';

import { gitOut, resolveRef, runGit } from './lib/git-run.mjs';
import { LOCKFILE, isManifest, summarize, underPrefix } from './lib/workspaces.mjs';

export const ADVISORY_FILE_LIMIT = 80;
const LIST_LIMIT = 10;

function nulList(text) {
  return text.split('\0').filter(Boolean);
}

function sample(files) {
  const shown = files.slice(0, LIST_LIMIT).join(', ');
  return files.length > LIST_LIMIT ? `${shown}, and ${files.length - LIST_LIMIT} more` : shown;
}

/** Files changed since the merge base with `base`: committed, staged, unstaged and untracked. */
export function changedFiles({ cwd, base }) {
  const mergeBase = gitOut(['merge-base', 'HEAD', base], { cwd });
  const diff = runGit(['diff', '--name-only', '-z', '--no-renames', mergeBase], { cwd });
  if (diff.status !== 0) throw new Error(`git diff failed: ${diff.stderr.trim()}`);
  const tracked = nulList(diff.stdout);
  const untracked = nulList(
    runGit(['ls-files', '-z', '--others', '--exclude-standard'], { cwd }).stdout,
  );
  return [...new Set([...tracked, ...untracked])].sort();
}

/** Would merging `base` into HEAD conflict? { conflicts: boolean, files, checked } */
export function mergeConflicts({ cwd, base }) {
  const result = runGit(
    ['merge-tree', '--write-tree', '--name-only', '--no-messages', 'HEAD', base],
    { cwd },
  );
  if (result.status === 0) return { conflicts: false, files: [], checked: true };
  if (result.status === 1) {
    const lines = result.stdout.split(/\r?\n/);
    const blank = lines.indexOf('');
    const files = lines.slice(1, blank === -1 ? undefined : blank).filter(Boolean);
    return { conflicts: true, files, checked: true };
  }
  return {
    conflicts: false,
    files: [],
    checked: false,
    reason: result.stderr.trim().split(/\r?\n/)[0],
  };
}

/**
 * Check the slice checked out at `cwd`. Returns the full result; `ok` is false
 * when there is any refusal. Throws only when the base itself cannot be resolved.
 */
export function checkSlice({
  cwd,
  base = 'origin/main',
  allow = [],
  maxFiles = ADVISORY_FILE_LIMIT,
  fetch = false,
}) {
  if (fetch) {
    const [remote, ...rest] = base.split('/');
    gitOut(['fetch', remote, rest.join('/')], { cwd });
  }
  const baseSha = resolveRef(base, { cwd });
  if (baseSha === null) {
    throw new Error(
      `base "${base}" does not resolve to a commit; run git fetch origin main or pass --base`,
    );
  }
  const files = changedFiles({ cwd, base });
  const groups = summarize(files);
  const warnings = [];
  const refusals = [];

  if (files.length === 0) warnings.push('no changed files against the base');
  if (files.length > maxFiles) {
    warnings.push(
      `${files.length} files changed (advisory limit ${maxFiles}); consider splitting the slice`,
    );
  }
  const branch = gitOut(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd });
  if (!branch.startsWith('slice/'))
    warnings.push(`branch "${branch}" is not a slice/<name> branch`);
  const behind = Number(gitOut(['rev-list', '--count', `HEAD..${baseSha}`], { cwd }));
  if (behind > 0) warnings.push(`the branch is ${behind} commit(s) behind ${base}`);
  const dirty = runGit(['status', '--porcelain'], { cwd })
    .stdout.split(/\r?\n/)
    .filter(Boolean).length;
  if (dirty > 0)
    warnings.push(
      `${dirty} uncommitted path(s) are included in the file list but not in the conflict check`,
    );

  if (files.includes(LOCKFILE)) {
    const others = files.filter((file) => file !== LOCKFILE && !isManifest(file));
    if (others.length > 0) {
      refusals.push(
        `${LOCKFILE} is mixed with ${others.length} other file(s) (${sample(others)}); a lockfile slice runs alone, with package.json manifests only`,
      );
    }
  }
  if (allow.length > 0) {
    const outside = files.filter((file) => !allow.some((prefix) => underPrefix(file, prefix)));
    if (outside.length > 0) {
      refusals.push(
        `${outside.length} file(s) outside the allowed concern (${allow.join(', ')}): ${sample(outside)}`,
      );
    }
  }
  const merge = mergeConflicts({ cwd, base });
  if (merge.conflicts) {
    refusals.push(`merging ${base} into this slice conflicts in: ${sample(merge.files)}`);
  } else if (!merge.checked) {
    warnings.push(`conflict check unavailable (${merge.reason}); needs git 2.38 or newer`);
  }

  return {
    base,
    baseSha,
    branch,
    count: files.length,
    files,
    groups,
    warnings,
    refusals,
    ok: refusals.length === 0,
  };
}

export function formatCheck(result) {
  const lines = [
    `Slice ${result.branch}: ${result.count} file(s) changed against ${result.base} (${result.baseSha.slice(0, 9)})`,
  ];
  for (const [group, count] of Object.entries(result.groups)) lines.push(`  ${group}: ${count}`);
  for (const warning of result.warnings) lines.push(`WARN: ${warning}`);
  for (const refusal of result.refusals) lines.push(`REFUSED: ${refusal}`);
  lines.push(result.ok ? 'SLICE CHECK: OK' : 'SLICE CHECK: REFUSED');
  return lines.join('\n');
}

const OPTIONS = {
  base: { type: 'string' },
  allow: { type: 'string' },
  'max-files': { type: 'string' },
  fetch: { type: 'boolean' },
  json: { type: 'boolean' },
};

/** CLI body; returns the process exit code. */
export function runCli(argv, { cwd = process.cwd(), out = console.log, err = console.error } = {}) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: OPTIONS,
      allowPositionals: false,
      strict: true,
    }));
  } catch (error) {
    err(`Usage error: ${error.message}`);
    return 2;
  }
  const maxFiles =
    values['max-files'] === undefined ? ADVISORY_FILE_LIMIT : Number(values['max-files']);
  if (!Number.isInteger(maxFiles) || maxFiles < 1) {
    err('Usage error: --max-files must be a positive integer');
    return 2;
  }
  try {
    const result = checkSlice({
      cwd,
      base: values.base,
      allow: (values.allow ?? '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
      maxFiles,
      fetch: Boolean(values.fetch),
    });
    out(values.json ? JSON.stringify(result, null, 2) : formatCheck(result));
    return result.ok ? 0 : 1;
  } catch (error) {
    err(`Blocked: ${error.message}`);
    return 1;
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = runCli(process.argv.slice(2));
}
