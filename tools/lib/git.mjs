// Git primitives for the gate tooling. Every helper here FAILS LOUDLY: a git
// error is never turned into an empty result, because an empty file list reads
// as "nothing changed" and lets a gate pass without checking anything. Callers
// that genuinely accept an empty answer say so at the call site.
import { execFileSync } from 'node:child_process';

/** Node's default stdout limit is 1 MiB; `git ls-files` alone passed it (1,049,843 bytes) and failed every gate. */
export const GIT_MAX_BUFFER_BYTES = 64 * 1024 * 1024;

export const ZERO_SHA = '0000000000000000000000000000000000000000';

/** Run git and return trimmed stdout; throws with git's own message on failure. */
export function git(args, options = {}) {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: GIT_MAX_BUFFER_BYTES,
      ...options,
    }).trim();
  } catch (error) {
    const stderr = String(error.stderr ?? '').trim();
    throw new Error(`git ${args.join(' ')} failed${stderr ? `: ${stderr}` : ''}`);
  }
}

/** Non-empty output lines of a git command. Throws when git fails. */
export function gitLines(args) {
  return git(args).split('\n').filter(Boolean);
}

/** The commit sha `ref` points at, or null when it does not resolve to a commit. */
export function resolveCommit(ref) {
  try {
    return git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  } catch {
    // `rev-parse --verify --quiet` exits non-zero for an unknown ref: that is
    // the answer to the question, not an error to propagate.
    return null;
  }
}

/** Throws a clear error when `ref` is not a commit this clone knows about. */
export function assertCommit(ref) {
  const sha = resolveCommit(ref);
  if (sha === null) {
    throw new Error(
      `comparison base "${ref}" does not resolve to a commit in this clone. ` +
        'Fetch it (git fetch origin) or pass an existing --base=<ref>.',
    );
  }
  return sha;
}

/** Tree hash of a commit-ish. */
export function treeOf(ref) {
  return git(['rev-parse', '--verify', `${ref}^{tree}`]);
}

/**
 * The base the local hooks compare against: CLAW_GATE_BASE when set, else
 * origin/HEAD, then origin/main,
 * then main. A missing remote ref is fetched once before falling through.
 * Throws when none resolves — a hook must never guess.
 */
export function resolveDefaultBase({ fetch = true, env = process.env } = {}) {
  // A stacked branch compares against its parent branch, not main.
  if (env.CLAW_GATE_BASE) {
    assertCommit(env.CLAW_GATE_BASE);
    return env.CLAW_GATE_BASE;
  }
  const candidates = ['origin/HEAD', 'origin/main', 'main'];
  for (const ref of candidates) {
    if (resolveCommit(ref) !== null) return ref;
  }
  if (fetch) {
    try {
      git(['fetch', '--quiet', 'origin', 'main']);
    } catch {
      // Offline or no remote: fall through to the loud error below.
    }
    for (const ref of candidates) {
      if (resolveCommit(ref) !== null) return ref;
    }
  }
  throw new Error(
    `no comparison base resolves (tried ${candidates.join(', ')}). ` +
      'Run `git fetch origin` or pass --base=<ref>.',
  );
}

/**
 * Parse the ref list git writes to a pre-push hook's stdin:
 * `<local ref> <local sha> <remote ref> <remote sha>` per line.
 * Deletions (local sha all zeros) are dropped — there is no tree to validate.
 */
export function parsePrePushRefs(stdinText) {
  return stdinText
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [localRef, localSha, remoteRef, remoteSha] = line.split(/\s+/u);
      return { localRef, localSha, remoteRef, remoteSha };
    })
    .filter((ref) => ref.localSha && ref.localSha !== ZERO_SHA);
}

/**
 * Contents of many git objects (`:path` is the index version, `HEAD:path` a committed one) read by ONE
 * `git cat-file --batch` process instead of one `git show` per path. Returns Map(ref -> text | null);
 * null means the object does not exist. A ref that cannot be sent on one line (a newline in a path)
 * is read with `git show`, so the answer is the same for every ref.
 */
export function readBlobs(refs) {
  const result = new Map();
  const batched = refs.filter((ref) => !ref.includes('\n'));
  if (batched.length > 0) {
    const out = execFileSync('git', ['cat-file', '--batch'], {
      input: `${batched.join('\n')}\n`,
      maxBuffer: GIT_MAX_BUFFER_BYTES,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let offset = 0;
    for (const ref of batched) {
      const end = out.indexOf(0x0a, offset);
      const header = out.toString('utf8', offset, end);
      offset = end + 1;
      if (header.endsWith(' missing') || header.endsWith(' ambiguous')) {
        result.set(ref, null);
        continue;
      }
      const size = Number(header.split(' ')[2]);
      result.set(ref, out.toString('utf8', offset, offset + size));
      offset += size + 1;
    }
  }
  for (const ref of refs.filter((r) => r.includes('\n'))) {
    try {
      result.set(
        ref,
        execFileSync('git', ['show', ref], {
          encoding: 'utf8',
          maxBuffer: GIT_MAX_BUFFER_BYTES,
          stdio: ['ignore', 'pipe', 'ignore'],
        }),
      );
    } catch {
      // `git show` fails for an object that does not exist: that is the answer, not an error.
      result.set(ref, null);
    }
  }
  return result;
}

/**
 * Paths printed by a git command, read the only safe way: NUL-separated and never quoted. Without
 * `-z` git quotes a non-ASCII name as "\303\251.ts", which matches no workspace directory, so a gate
 * would silently skip the workspace. Callers name the command (`diff`, `ls-files`, `grep`, ...) and
 * its options; `-z` is added here, and `diff`-like commands get `--no-renames` so a file that moved
 * out of a workspace is listed under its OLD path too (as a deletion) and that workspace is judged.
 */
export function gitPaths(args, options = {}) {
  // The subcommand is the first word that is not a global option (`-C <dir>` and `-c <k=v>` take a value).
  let subcommand = -1;
  for (let index = 0; index < args.length && subcommand === -1; index += 1) {
    if (args[index] === '-C' || args[index] === '-c') index += 1;
    else if (!args[index].startsWith('-')) subcommand = index;
  }
  const at = subcommand === -1 ? 0 : subcommand + 1;
  const extra = ['-z'];
  if (['diff', 'diff-tree', 'status'].includes(args[subcommand] ?? '')) extra.push('--no-renames');
  // Options go right after the subcommand; a `--` pathspec separator stays last.
  const withFlags = [
    ...args.slice(0, at),
    ...extra.filter((flag) => !args.includes(flag)),
    ...args.slice(at),
  ];
  try {
    return splitNul(
      execFileSync('git', withFlags, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: GIT_MAX_BUFFER_BYTES,
        ...options,
      }),
    );
  } catch (error) {
    const stderr = String(error.stderr ?? '').trim();
    throw new Error(`git ${withFlags.join(' ')} failed${stderr ? `: ${stderr}` : ''}`);
  }
}

/** Split NUL-terminated git output into its records (no trimming: a name may start or end with a space). */
export function splitNul(text) {
  return text.split('\0').filter((record) => record !== '');
}

/**
 * True when a path from git cannot be trusted to name a workspace file: still quoted (git was run
 * without -z) or carrying a control character. A gate treats such a path as a reason to widen its
 * scope, never to narrow it.
 */
export function isUnmappablePath(path) {
  if (path.startsWith('"')) return true;
  for (let index = 0; index < path.length; index += 1) {
    const code = path.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
