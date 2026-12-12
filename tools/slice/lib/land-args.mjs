// Command line and path-list parsing for slice:land.
import { readFileSync } from 'node:fs';

export const USAGE = `usage: slice:land [--name <slice>] (--paths a,b | --paths-file <file>) --message-file <file>
                  [--summary "<what the slice changed>"] [--qa-file <json>] [--regen "<cmd>"]...
                  [--pr-title "<title>"] [--watch]
Run inside the slice worktree (../claw-slices/<name>, branch slice/<name>).
Exit codes: 0 landed (or merged, with --watch)  1 refused or failed  2 rebase conflict, aborted
            3 CI red (--watch)  4 watch timed out  5 PR closed without merging`;

/** Parse argv into options. Throws an Error with a usage hint on unknown or missing values. */
export function parseArgs(argv) {
  const opts = {
    name: null,
    paths: null,
    pathsFile: null,
    messageFile: null,
    summary: null,
    qaFile: null,
    regen: [],
    prTitle: null,
    watch: false,
    help: false,
  };
  const takeValue = (i, flag) => {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new Error(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const flag = eq > 0 ? arg.slice(0, eq) : arg;
    const inline = eq > 0 ? arg.slice(eq + 1) : null;
    const value = () => {
      if (inline !== null) return inline;
      const v = takeValue(i, flag);
      i += 1;
      return v;
    };
    switch (flag) {
      case '--name':
        opts.name = value();
        break;
      case '--paths':
        opts.paths = value();
        break;
      case '--paths-file':
        opts.pathsFile = value();
        break;
      case '--message-file':
        opts.messageFile = value();
        break;
      case '--summary':
        opts.summary = value();
        break;
      case '--qa-file':
        opts.qaFile = value();
        break;
      case '--regen':
        opts.regen.push(value());
        break;
      case '--pr-title':
        opts.prTitle = value();
        break;
      case '--watch':
        opts.watch = true;
        break;
      case '--help':
      case '-h':
        opts.help = true;
        break;
      default:
        throw new Error(`unknown argument ${flag}`);
    }
  }
  if (opts.paths !== null && opts.pathsFile !== null) {
    throw new Error('give --paths or --paths-file, not both');
  }
  return opts;
}

/** Normalise one explicit path; throws when it is not a plain repo-relative file or directory. */
export function normalizePath(raw) {
  let p = String(raw).trim().replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/\/+$/u, '');
  if (p === '' || p === '.') throw new Error(`path "${raw}" is not an explicit path`);
  if (/^[a-zA-Z]:/u.test(p) || p.startsWith('/'))
    throw new Error(`path "${raw}" must be repo-relative`);
  if (p.split('/').includes('..')) throw new Error(`path "${raw}" must not contain ..`);
  if (/[*?[\]{}]/u.test(p)) throw new Error(`path "${raw}" is a pattern; list explicit paths only`);
  if (p === '.git' || p.startsWith('.git/')) throw new Error(`path "${raw}" is inside .git`);
  p = p.replace(/\/{2,}/gu, '/');
  return p;
}

/** The slice's explicit path list from --paths or --paths-file (CRLF-safe, `#` comments allowed). */
export function readPathList(opts, readFile = (f) => readFileSync(f, 'utf8')) {
  let raw;
  if (opts.paths !== null) raw = opts.paths.split(',');
  else if (opts.pathsFile !== null) raw = readFile(opts.pathsFile).split(/\r?\n/u);
  else throw new Error('give the slice paths with --paths a,b or --paths-file <file>');
  const list = raw
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
    .map(normalizePath);
  if (list.length === 0) throw new Error('the slice path list is empty');
  return [...new Set(list)];
}

/** True when `file` is one of the listed paths or lies under a listed directory. */
export function isListed(file, list) {
  const f = file.replace(/\\/gu, '/');
  return list.some((p) => f === p || f.startsWith(`${p}/`));
}

/** Split a `--regen "node tools/x.mjs --flag"` string into [command, ...args]. */
export function splitCommand(text) {
  const parts = text.match(/"[^"]*"|\S+/gu) ?? [];
  return parts.map((p) => p.replace(/^"|"$/gu, ''));
}
