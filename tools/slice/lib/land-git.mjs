// Thin git helpers over the injected runner. Nothing here knows about slices.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { scrub } from './land-runner.mjs';

export class LandError extends Error {
  constructor(message, code = 1) {
    super(message);
    this.name = 'LandError';
    this.code = code;
  }
}

const failure = (args, r) =>
  new LandError(
    `git ${args.join(' ')} failed: ${scrub(r.stderr || r.stdout)
      .trim()
      .slice(0, 600)}`,
  );

/** Bind a runner to a working directory and extra environment. */
export function createGit(run, cwd, env = {}) {
  const raw = (args, options = {}) =>
    run('git', args, {
      cwd,
      ...options,
      env: { GIT_EDITOR: 'true', GIT_TERMINAL_PROMPT: '0', ...env, ...(options.env ?? {}) },
    });
  /** stdout (trimmed); throws a LandError carrying git's message on a non-zero exit. */
  const out = async (args, options) => {
    const r = await raw(args, options);
    if (r.status !== 0) throw failure(args, r);
    return r.stdout.trim();
  };
  /** stdout untrimmed (for -z and porcelain output). */
  const outRaw = async (args, options) => {
    const r = await raw(args, options);
    if (r.status !== 0) throw failure(args, r);
    return r.stdout;
  };
  /** true when the command exits 0. */
  const ok = async (args, options) => (await raw(args, options)).status === 0;
  return { raw, out, outRaw, ok, cwd, env };
}

/** Porcelain v1 `-z` status as [{ x, y, path }]; renames report the new path. */
export async function statusEntries(git) {
  const text = await git.outRaw(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  const parts = text.split('\0');
  const entries = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (part.length < 4) continue;
    entries.push({ x: part[0], y: part[1], path: part.slice(3) });
    if (part[0] === 'R' || part[0] === 'C') i += 1;
  }
  return entries;
}

export async function rebaseInProgress(git) {
  for (const dir of ['rebase-merge', 'rebase-apply']) {
    const p = await git.out(['rev-parse', '--git-path', dir]);
    if (existsSync(resolve(git.cwd, p))) return true;
  }
  return false;
}
