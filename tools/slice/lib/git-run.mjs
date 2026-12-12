// Git primitives for the slice tooling. Unlike tools/lib/git.mjs these take an
// explicit `cwd` (a slice tool runs against a main checkout, a slice worktree
// or a temporary test repository, never "whatever process.cwd() is").
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

const MAX_BUFFER = 64 * 1024 * 1024;

/** Run git and return { status, stdout, stderr } without ever throwing on a non-zero exit. */
export function runGit(args, { cwd } = {}) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  if (result.error) {
    return { status: null, stdout: '', stderr: String(result.error.message ?? result.error) };
  }
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/** Run git and return trimmed stdout; throws with git's own message on a non-zero exit. */
export function gitOut(args, options = {}) {
  const result = runGit(args, options);
  if (result.status !== 0) {
    const detail = result.stderr.trim();
    throw new Error(`git ${args.join(' ')} failed${detail ? `: ${detail}` : ''}`);
  }
  return result.stdout.trim();
}

/** Non-empty trimmed lines of a git command; throws when git fails. */
export function gitLines(args, options = {}) {
  return gitOut(args, options)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** The commit `ref` points at, or null when it does not resolve to a commit. */
export function resolveRef(ref, options = {}) {
  const result = runGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], options);
  return result.status === 0 ? result.stdout.trim() : null;
}

/** True when `ancestor` is reachable from `descendant`. */
export function isAncestor(ancestor, descendant, options = {}) {
  return runGit(['merge-base', '--is-ancestor', ancestor, descendant], options).status === 0;
}

/**
 * The main checkout's root, even when `cwd` is a linked worktree: the ledger and
 * every worktree decision belong to the one main checkout.
 */
export function mainRepoRoot(cwd = process.cwd()) {
  const common = gitOut(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd });
  if (basename(common) === '.git') return normalizePath(dirname(common));
  return normalizePath(gitOut(['rev-parse', '--show-toplevel'], { cwd }));
}

/**
 * One spelling for a path so two spellings of the same directory compare equal:
 * real path (expands Windows 8.3 names), forward slashes, and a lowercase drive
 * letter / path on win32 (a drive-letter case mismatch is a known trap here).
 */
export function normalizePath(path) {
  let resolved = resolve(path);
  try {
    resolved = realpathSync.native(resolved);
  } catch {
    // A path that does not exist (yet, or any more) is still comparable by spelling.
  }
  const slashed = resolved.replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? slashed.toLowerCase() : slashed;
}

/**
 * The same path in a stable display spelling (forward slashes, real casing is
 * not preserved on win32 because realpath already chose one).
 */
export function displayPath(path) {
  return resolve(path).replace(/\\/g, '/');
}

/** Parse `git worktree list --porcelain` into [{ path, head, branch, detached, prunable }]. */
export function parseWorktreeList(text) {
  const worktrees = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') {
      current = null;
    } else if (line.startsWith('worktree ')) {
      current = { path: line.slice('worktree '.length), head: null, branch: null };
      current.detached = false;
      current.prunable = false;
      worktrees.push(current);
    } else if (current) {
      if (line.startsWith('HEAD ')) current.head = line.slice(5);
      else if (line.startsWith('branch ')) current.branch = line.slice(7);
      else if (line === 'detached') current.detached = true;
      else if (line.startsWith('prunable')) current.prunable = true;
    }
  }
  return worktrees;
}

/** The worktrees git knows about for the repository `cwd` belongs to. */
export function listWorktrees(options = {}) {
  return parseWorktreeList(gitOut(['worktree', 'list', '--porcelain'], options));
}
