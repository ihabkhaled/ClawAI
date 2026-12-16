// How the repo's tools run Oxlint and read its answer. One place, so the ratchet, the parity tool
// and the root checks cannot drift apart. Oxlint is started as `node <bin>` (never an npm shim), the
// same rule the lint-staged config follows.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { repoPath } from '../../lib/repo.mjs';

import { oxlintCodeToEslintRule } from './rule-ids.mjs';

export const OXLINT_BIN = repoPath('node_modules', 'oxlint', 'bin', 'oxlint');

const CONFIG_NAMES = [
  'oxlint.config.ts',
  'oxlint.config.mts',
  'oxlint.config.mjs',
  'oxlint.config.js',
  '.oxlintrc.json',
  '.oxlintrc.jsonc',
];

/** The Oxlint config a directory uses: its own when it has one, the root one otherwise, else null. */
export function findOxlintConfig(absDir) {
  for (const base of [absDir, repoPath()]) {
    for (const name of CONFIG_NAMES) {
      if (existsSync(join(base, name))) return join(base, name);
    }
  }
  return null;
}

/**
 * Oxlint reads its type-aware setting only from a root config, and a workspace is run as its own root
 * with the flag on the command line. The workspace's own `lint` script says whether it wants it
 * (`oxlint --type-aware src/`), so the ratchet, the hooks and the parity tool follow that script.
 */
export function usesTypeAware(absDir) {
  try {
    return (
      JSON.parse(readFileSync(join(absDir, 'package.json'), 'utf8')).scripts?.lint ?? ''
    ).includes('--type-aware');
  } catch {
    return false;
  }
}

/** Start a child process and collect its output. Resolves with the exit code, never rejects on a non-zero exit. */
export function spawnCollect(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.on('error', reject);
    child.on('close', (code) =>
      resolve({
        code,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
      }),
    );
  });
}

/** Pull the JSON object out of Oxlint's output (a banner or a warning may surround it). */
export function parseOxlintJson(stdout) {
  const start = stdout.indexOf('{');
  const end = stdout.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  try {
    return JSON.parse(stdout.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Run Oxlint in `cwd` over `targets` and return its diagnostics with ESLint rule ids.
 * Exit code 1 only means "it found errors"; anything that left no JSON is a real failure.
 * `args` go before the targets (for example `['--fix']`); the config is found by Oxlint itself
 * unless `config` is given.
 */
export async function runOxlint({
  cwd,
  targets = ['src/'],
  config,
  args = [],
  typeAware = usesTypeAware(cwd),
}) {
  const { code, stdout, stderr } = await spawnCollect(
    process.execPath,
    oxlintArgv({ config, args: [...typeFlag(typeAware), ...args], targets }),
    {
      cwd,
      maxBuffer: 1 << 30,
    },
  );
  return readResult(cwd, code, stdout, stderr);
}

/** The same run, blocking: for callers that are synchronous (the ratchet). */
export function runOxlintSync({
  cwd,
  targets = ['src/'],
  config,
  args = [],
  typeAware = usesTypeAware(cwd),
}) {
  try {
    const stdout = execFileSync(
      process.execPath,
      oxlintArgv({ config, args: [...typeFlag(typeAware), ...args], targets }),
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: 1 << 30,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    return readResult(cwd, 0, stdout, '');
  } catch (error) {
    // Exit 1 means it found errors; the JSON is still on stdout.
    if (typeof error.stdout !== 'string') throw error;
    return readResult(cwd, error.status, error.stdout, String(error.stderr ?? ''));
  }
}

export const typeFlag = (on) => (on ? ['--type-aware'] : []);

const oxlintArgv = ({ config, args, targets }) => [
  OXLINT_BIN,
  '--format=json',
  ...(config ? ['-c', config] : []),
  ...args,
  ...targets,
];

function readResult(cwd, code, stdout, stderr) {
  const json = parseOxlintJson(stdout);
  if (json === null) {
    throw new Error(
      `oxlint produced no JSON in ${cwd} (exit ${code}): ${(stderr || stdout).slice(0, 2000)}`,
    );
  }
  return { code, diagnostics: json.diagnostics.map((d) => toFinding(d, cwd)) };
}

/** One Oxlint diagnostic as `{ file, line, column, rule, severity, message, code }`, file repo-relative. */
export function toFinding(diagnostic, cwd) {
  const span = diagnostic.labels?.[0]?.span;
  const absolute = join(cwd, diagnostic.filename ?? '');
  return {
    file: diagnostic.filename ? relative(repoPath(), absolute).split(sep).join('/') : '(unknown)',
    line: span?.line ?? 0,
    column: span?.column ?? 0,
    rule: oxlintCodeToEslintRule(diagnostic.code),
    severity: diagnostic.severity === 'error' ? 2 : 1,
    message: diagnostic.message,
    code: diagnostic.code ?? null,
  };
}
