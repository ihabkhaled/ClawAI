#!/usr/bin/env node
// Slice ledger CLI — the only place a slice's worktree is created or removed.
//
//   node tools/slice/ledger.mjs start <name> [--depends-on a,b] [--owner x] [--no-fetch]
//   node tools/slice/ledger.mjs set <name> --state <STATE> [--pr N] [--note "..."] [--reason "..."]
//   node tools/slice/ledger.mjs list [--json]
//   node tools/slice/ledger.mjs remove <name> [--force]
//
// A slice = branch `slice/<name>` + git worktree `../claw-slices/<name>` + an
// entry in the local, git-ignored `.ai/local/slices.json`. `slice:status`
// reconciles the three; this tool keeps them together when they change.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { isMain } from '../lib/repo.mjs';

import {
  displayPath,
  gitOut,
  isAncestor,
  listWorktrees,
  mainRepoRoot,
  normalizePath,
  resolveRef,
  runGit,
} from './lib/git-run.mjs';
import {
  LedgerError,
  SLICE_STATES,
  TERMINAL_STATES,
  applyPatch,
  branchFor,
  ledgerPathFor,
  readLedger,
  updateLedger,
  validateName,
} from './lib/ledger-store.mjs';

export const DEFAULT_BASE = 'origin/main';
export const WORKTREE_DIR = 'claw-slices';

function nowIsoFrom(now) {
  return new Date(now()).toISOString();
}

function slicesRoot(repoRoot, worktreeRoot) {
  return worktreeRoot ?? resolve(repoRoot, '..', WORKTREE_DIR);
}

/** Create the branch, the worktree and the ledger entry for a new slice. Returns the entry. */
export function startSlice({
  repoRoot,
  name,
  dependsOn = [],
  owner = 'agent',
  base = DEFAULT_BASE,
  fetch = true,
  worktreeRoot,
  now = Date.now,
  lockOptions,
}) {
  const nameProblem = validateName(name);
  if (nameProblem) throw new LedgerError(nameProblem);
  const ledgerPath = ledgerPathFor(repoRoot);
  const before = readLedger(ledgerPath);
  if (before.slices[name])
    throw new LedgerError(`slice "${name}" already exists (${before.slices[name].state})`);
  for (const dep of dependsOn) {
    const entry = before.slices[dep];
    if (!entry) throw new LedgerError(`dependency "${dep}" is not in the ledger`);
    if (entry.state === 'ABANDONED') throw new LedgerError(`dependency "${dep}" is ABANDONED`);
  }
  const worktreePath = join(slicesRoot(repoRoot, worktreeRoot), name);
  if (existsSync(worktreePath)) throw new LedgerError(`${worktreePath} already exists`);

  if (fetch) {
    const [remote, ...rest] = base.split('/');
    const branch = rest.join('/');
    if (!branch) throw new LedgerError(`base "${base}" is not <remote>/<branch>; cannot fetch it`);
    gitOut(['fetch', remote, branch], { cwd: repoRoot });
  }
  const baseSha = resolveRef(base, { cwd: repoRoot });
  if (baseSha === null) throw new LedgerError(`base "${base}" does not resolve to a commit`);
  gitOut(['worktree', 'add', '-b', branchFor(name), worktreePath, baseSha], { cwd: repoRoot });

  const iso = nowIsoFrom(now);
  const entry = {
    name,
    branch: branchFor(name),
    worktreePath: displayPath(worktreePath),
    owner,
    state: 'STARTED',
    createdAt: iso,
    updatedAt: iso,
    prNumber: null,
    headSha: baseSha,
    handoffNote: null,
    parkedReason: null,
    dependsOn: [...dependsOn],
  };
  try {
    updateLedger(
      ledgerPath,
      (ledger) => {
        if (ledger.slices[name]) throw new LedgerError(`slice "${name}" was created concurrently`);
        ledger.slices[name] = entry;
      },
      { now, ...lockOptions },
    );
  } catch (error) {
    // Do not leave a worktree nobody records: undo what this call created.
    runGit(['worktree', 'remove', '--force', worktreePath], { cwd: repoRoot });
    runGit(['branch', '-D', branchFor(name)], { cwd: repoRoot });
    throw error;
  }
  return entry;
}

/** Change a slice's state / PR number / handoff note. Returns the updated entry. */
export function setSlice({
  repoRoot,
  name,
  state,
  prNumber,
  note,
  reason,
  resolveHead = true,
  now = Date.now,
  lockOptions,
}) {
  if (state === undefined && prNumber === undefined && note === undefined && reason === undefined) {
    throw new LedgerError('nothing to set: pass --state, --pr, --note or --reason');
  }
  const patch = { state, prNumber, note, reason };
  if (resolveHead && state !== undefined) {
    const head = resolveRef(branchFor(name), { cwd: repoRoot });
    if (head) patch.headSha = head;
  }
  return updateLedger(
    ledgerPathFor(repoRoot),
    (ledger) => {
      const entry = ledger.slices[name];
      if (!entry) throw new LedgerError(`slice "${name}" is not in the ledger`);
      const next = applyPatch(entry, patch, nowIsoFrom(now), ledger);
      ledger.slices[name] = next;
      return next;
    },
    { now, ...lockOptions },
  );
}

/** All entries, oldest first. */
export function listSlices({ repoRoot }) {
  const ledger = readLedger(ledgerPathFor(repoRoot));
  return Object.values(ledger.slices).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * Remove a MERGED or ABANDONED slice: its worktree (only when clean), its
 * local branch and its ledger entry. Returns { removedWorktree, removedBranch, notes }.
 */
export function removeSlice({
  repoRoot,
  name,
  force = false,
  base = DEFAULT_BASE,
  now = Date.now,
  lockOptions,
}) {
  const ledgerPath = ledgerPathFor(repoRoot);
  const entry = readLedger(ledgerPath).slices[name];
  if (!entry) throw new LedgerError(`slice "${name}" is not in the ledger`);
  if (!TERMINAL_STATES.includes(entry.state)) {
    throw new LedgerError(
      `"${name}" is ${entry.state}; only MERGED or ABANDONED slices can be removed`,
    );
  }
  runGit(['worktree', 'prune'], { cwd: repoRoot });
  const branch = branchFor(name);
  const notes = [];
  const want = normalizePath(entry.worktreePath);
  const worktree = listWorktrees({ cwd: repoRoot }).find(
    (item) => normalizePath(item.path) === want,
  );
  if (worktree) {
    if (worktree.branch !== `refs/heads/${branch}`) {
      throw new LedgerError(`${entry.worktreePath} is not on ${branch}; refusing to remove it`);
    }
    if (want === normalizePath(repoRoot))
      throw new LedgerError('refusing to remove the main checkout');
    const dirty = gitOut(['status', '--porcelain'], { cwd: worktree.path });
    if (dirty !== '') {
      throw new LedgerError(
        `${entry.worktreePath} has uncommitted changes; commit, stash or discard them first`,
      );
    }
  }
  const branchSha = resolveRef(branch, { cwd: repoRoot });
  if (branchSha && entry.state === 'ABANDONED' && !force) {
    const baseSha = resolveRef(base, { cwd: repoRoot });
    if (baseSha === null || !isAncestor(branchSha, baseSha, { cwd: repoRoot })) {
      throw new LedgerError(
        `${branch} has commits that are not in ${base}; pass --force to drop them`,
      );
    }
  }
  if (worktree) gitOut(['worktree', 'remove', worktree.path], { cwd: repoRoot });
  let removedBranch = false;
  if (branchSha) {
    gitOut(['branch', '-D', branch], { cwd: repoRoot });
    removedBranch = true;
  }
  if (!branchSha) notes.push(`${branch} was already gone`);
  updateLedger(
    ledgerPath,
    (ledger) => {
      Reflect.deleteProperty(ledger.slices, name);
    },
    { now, ...lockOptions },
  );
  return { removedWorktree: Boolean(worktree), removedBranch, notes };
}

function formatList(entries) {
  if (entries.length === 0) return 'No slices in the ledger.';
  return entries
    .map((entry) => {
      const pr = entry.prNumber ? ` PR #${entry.prNumber}` : '';
      const deps = entry.dependsOn.length > 0 ? ` after ${entry.dependsOn.join(',')}` : '';
      return `${entry.name}  ${entry.state}${pr}  ${entry.owner}  updated ${entry.updatedAt}${deps}`;
    })
    .join('\n');
}

const OPTIONS = {
  'depends-on': { type: 'string' },
  owner: { type: 'string' },
  state: { type: 'string' },
  pr: { type: 'string' },
  note: { type: 'string' },
  reason: { type: 'string' },
  json: { type: 'boolean' },
  force: { type: 'boolean' },
  'no-fetch': { type: 'boolean' },
};

function parsePr(value) {
  if (value === undefined) return undefined;
  if (!/^[1-9][0-9]*$/.test(value))
    throw new LedgerError(`--pr must be a positive integer, got "${value}"`);
  return Number(value);
}

/** CLI body; returns the process exit code. `out`/`err` are injectable for tests. */
export function runCli(
  argv,
  { cwd = process.cwd(), out = console.log, err = console.error, ...deps } = {},
) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    err(`Usage error: ${error.message}`);
    return 2;
  }
  const [command, name] = parsed.positionals;
  const { values } = parsed;
  try {
    const repoRoot = deps.repoRoot ?? mainRepoRoot(cwd);
    if (command === 'start') {
      if (!name)
        throw new LedgerError('usage: ledger.mjs start <name> [--depends-on a,b] [--owner x]');
      const entry = startSlice({
        repoRoot,
        name,
        owner: values.owner,
        dependsOn: (values['depends-on'] ?? '').split(',').filter(Boolean),
        fetch: !values['no-fetch'],
        ...deps,
      });
      if (values.json) out(JSON.stringify(entry, null, 2));
      else out(`Started ${entry.name}: branch ${entry.branch}, worktree ${entry.worktreePath}`);
      return 0;
    }
    if (command === 'set') {
      if (!name)
        throw new LedgerError('usage: ledger.mjs set <name> --state <STATE> [--pr N] [--note ...]');
      const state = values.state?.toUpperCase();
      if (state !== undefined && !SLICE_STATES.includes(state)) {
        throw new LedgerError(
          `unknown state "${values.state}"; use one of ${SLICE_STATES.join(', ')}`,
        );
      }
      const entry = setSlice({
        repoRoot,
        name,
        state,
        prNumber: parsePr(values.pr),
        note: values.note,
        reason: values.reason,
        ...deps,
      });
      out(values.json ? JSON.stringify(entry, null, 2) : `${entry.name} is ${entry.state}`);
      return 0;
    }
    if (command === 'list') {
      const entries = listSlices({ repoRoot });
      out(values.json ? JSON.stringify(entries, null, 2) : formatList(entries));
      return 0;
    }
    if (command === 'remove') {
      if (!name) throw new LedgerError('usage: ledger.mjs remove <name> [--force]');
      const result = removeSlice({ repoRoot, name, force: Boolean(values.force), ...deps });
      out(
        `Removed ${name} (worktree: ${result.removedWorktree ? 'removed' : 'none'}, branch: ${result.removedBranch ? 'removed' : 'none'})`,
      );
      return 0;
    }
    err('usage: ledger.mjs <start|set|list|remove> ...');
    return 2;
  } catch (error) {
    err(`Blocked: ${error.message}`);
    return 1;
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = runCli(process.argv.slice(2));
}
