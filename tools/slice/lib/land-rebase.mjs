// Rebase the slice branch on origin/main and settle the conflicts that have a safe answer.
//
// During a rebase "ours" is the upstream (origin/main) and "theirs" is the slice's commit.
//   generated  take origin/main's copy, regenerate once the rebase is done, amend the tip
//   mixed      only fragment-number differences are settled (origin/main's side wins)
//   union      locale dictionaries and the ADR index keep both sides
//   lockfile   stop: "lockfile slice must run alone"
//   other      stop with the file list
// A stop always ends in `git rebase --abort`, exit code 2.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { LandError, rebaseInProgress, statusEntries } from './land-git.mjs';
import {
  classifyConflict,
  isDerivedPath,
  resolveCountOnly,
  resolveUnion,
} from './generated-files.mjs';
import { excerpt } from './land-runner.mjs';

const CONFLICT_CODES = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);
const MAX_ROUNDS = 100;

async function conflictedEntries(git) {
  return (await statusEntries(git)).filter((e) => CONFLICT_CODES.has(`${e.x}${e.y}`));
}

async function abortRebase(git, log) {
  const r = await git.raw(['rebase', '--abort']);
  if (r.status !== 0)
    log(`warning: git rebase --abort exited ${String(r.status)}: ${excerpt(r.stderr, 3)}`);
}

/** Settle one conflicted file. Returns { kind, resolved: boolean, reason? }. */
async function settle(git, entry) {
  const kind = classifyConflict(entry.path);
  const code = `${entry.x}${entry.y}`;
  if (kind === 'generated') {
    if (entry.x === 'D') {
      await git.out(['rm', '-f', '--quiet', '--', entry.path]);
    } else {
      await git.out(['checkout', '--ours', '--', entry.path]);
      await git.out(['add', '--', entry.path]);
    }
    return { kind, resolved: true };
  }
  if (kind === 'mixed' || kind === 'union') {
    if (code !== 'UU' && code !== 'AA') {
      return { kind, resolved: false, reason: `one side deleted the file (${code})` };
    }
    const abs = join(git.cwd, entry.path);
    const text = readFileSync(abs, 'utf8');
    const result = kind === 'union' ? resolveUnion(text, entry.path) : resolveCountOnly(text);
    if (result.unresolved) return { kind, resolved: false, reason: result.unresolved };
    writeFileSync(abs, result.text);
    await git.out(['add', '--', entry.path]);
    return { kind, resolved: true };
  }
  return { kind, resolved: false, reason: 'not a file slice:land may merge on its own' };
}

async function regenerate(git, run, commands, log) {
  for (const [command, ...args] of commands) {
    log(`regenerating: ${[command, ...args].join(' ')}`);
    const r = await run(command, args, { cwd: git.cwd, env: git.env });
    if (r.status !== 0) {
      throw new LandError(
        `regeneration failed (${[command, ...args].join(' ')}): ${excerpt(r.stderr || r.stdout, 8)}`,
      );
    }
  }
  const dirty = await statusEntries(git);
  const foreign = dirty.filter((e) => !isDerivedPath(e.path));
  if (foreign.length > 0) {
    throw new LandError(
      `regeneration touched non-derived path(s): ${foreign
        .slice(0, 5)
        .map((e) => e.path)
        .join(', ')}; refusing to commit them`,
    );
  }
  if (dirty.length === 0) return false;
  await git.out(['add', '--', ...dirty.map((e) => e.path)]);
  const commit = await git.raw(['commit', '--amend', '--no-edit']);
  if (commit.status !== 0) {
    throw new LandError(
      `amending the regenerated files failed: ${excerpt(commit.stderr || commit.stdout, 12)}`,
    );
  }
  return true;
}

/**
 * Rebase HEAD on origin/main. Resolves to { rebased, regenerated, notes }. Throws a LandError with
 * code 2 (after `git rebase --abort`) when a conflict cannot be settled here.
 */
export async function rebaseOnMain({ git, run, regenCommands, log }) {
  if (await git.ok(['merge-base', '--is-ancestor', 'origin/main', 'HEAD'])) {
    return { rebased: false, regenerated: false, notes: [] };
  }
  log('rebasing on origin/main');
  const notes = [];
  let regenNeeded = false;
  let idle = 0;
  let result = await git.raw(['rebase', 'origin/main']);
  for (let round = 0; result.status !== 0; round += 1) {
    if (round >= MAX_ROUNDS) {
      await abortRebase(git, log);
      throw new LandError('rebase did not finish after 100 conflict rounds; aborted', 2);
    }
    if (!(await rebaseInProgress(git))) {
      throw new LandError(
        `git rebase origin/main failed: ${excerpt(result.stderr || result.stdout, 8)}`,
      );
    }
    const conflicts = await conflictedEntries(git);
    idle = conflicts.length === 0 ? idle + 1 : 0;
    if (idle > 1) {
      await abortRebase(git, log);
      throw new LandError(
        `git rebase stopped without a conflict and aborted: ${excerpt(result.stderr || result.stdout, 8)}`,
      );
    }
    const lock = conflicts.find((e) => classifyConflict(e.path) === 'lockfile');
    if (lock) {
      await abortRebase(git, log);
      throw new LandError(
        `lockfile slice must run alone: ${lock.path} conflicts with origin/main. Rebase aborted; land this slice when no other slice touches the lockfile.`,
        2,
      );
    }
    const stuck = [];
    for (const entry of conflicts) {
      const settled = await settle(git, entry);
      if (!settled.resolved) stuck.push(`${entry.path} (${settled.reason})`);
      else {
        notes.push(`${settled.kind}: ${entry.path}`);
        if (settled.kind === 'generated' || settled.kind === 'mixed') regenNeeded = true;
      }
    }
    if (stuck.length > 0) {
      await abortRebase(git, log);
      throw new LandError(
        `rebase conflict in file(s) slice:land cannot merge; rebase aborted. Resolve by hand or re-slice:\n  ${stuck.join('\n  ')}`,
        2,
      );
    }
    const staged = !(await git.ok(['diff', '--cached', '--quiet']));
    result = await git.raw(['rebase', staged ? '--continue' : '--skip']);
  }
  let regenerated = false;
  if (regenNeeded) regenerated = await regenerate(git, run, regenCommands, log);
  return { rebased: true, regenerated, notes };
}
