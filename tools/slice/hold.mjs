#!/usr/bin/env node
// slice:hold — the deploy hold flag for waves of 3+ slices. While a wave is
// being landed, pushes to main should not each deploy production; the hold says
// so. Two places carry it:
//
//   1. a LOCAL json file (.ai/local/deploy-hold.json, gitignored, never committed)
//   2. the GitHub repository variable CLAW_DEPLOY_HOLD, set through `gh`
//
// This tool does NOT touch any workflow file. How CI reads the variable is a
// separate decision; here the variable is only set, read and deleted.
//
//   slice:hold on --wave <name> --reason "<why>" [--slices <n>] [--force] [--local-only] [--repo owner/name]
//   slice:hold off [--wave <name>] [--force] [--local-only] [--repo owner/name]
//   slice:hold status [--json] [--local-only] [--repo owner/name]
//
// Exit: 0 both places agree with the request; 1 bad input; 3 refused (another
// wave's hold is on); 5 the local file changed but the remote variable did NOT
// (gh missing, not signed in, or failed).
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { isMain, repoPath } from '../lib/repo.mjs';
import { takeFlag, takeOption } from './lib/queue-fs.mjs';

export const HOLD_VARIABLE = 'CLAW_DEPLOY_HOLD';
export const EXIT_PARTIAL = 5;
const WAVE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const REPO_NAME = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const REASON_MAX = 200;

const USAGE = `usage:
  slice:hold on --wave <name> --reason "<why>" [--slices <n>] [--force] [--local-only] [--repo owner/name]
  slice:hold off [--wave <name>] [--force] [--local-only] [--repo owner/name]
  slice:hold status [--json] [--local-only] [--repo owner/name]
exit: 0 ok; 1 bad input; 3 refused; 5 local file changed but the remote variable was NOT set/cleared`;

export class HoldError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'HoldError';
    this.code = code;
  }
}

export function holdFile(env = process.env) {
  return env.CLAW_HOLD_FILE || repoPath('.ai', 'local', 'deploy-hold.json');
}

/** Real runner: `gh <args>` with no shell. Resolves {status, stdout, stderr, error}. */
export function ghRunner(args, { input } = {}) {
  const result = spawnSync('gh', args, {
    encoding: 'utf8',
    input,
    shell: false,
    windowsHide: true,
    timeout: 30_000,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error ?? null,
  };
}

/** The reason is stored in a repository variable: one short plain line, no control characters. */
export function cleanReason(reason) {
  return String(reason ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, REASON_MAX);
}

function repoArgs(repo) {
  if (repo === undefined) return [];
  if (!REPO_NAME.test(repo))
    throw new HoldError(`--repo must look like owner/name, got "${repo}"`, 1);
  return ['-R', repo];
}

export function readLocal(file) {
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  try {
    return JSON.parse(raw.replace(/^﻿/, ''));
  } catch {
    return { corrupt: true };
  }
}

function explain(result) {
  if (result.error?.code === 'ENOENT')
    return { state: 'unavailable', detail: 'gh is not installed or not on PATH' };
  if (result.error) return { state: 'failed', detail: result.error.message };
  const text = `${result.stderr}${result.stdout}`.trim().split(/\r?\n/)[0] ?? '';
  return { state: 'failed', detail: text || `gh exited ${result.status}` };
}

/** Remote half of `on`: set the variable. */
function setRemote(runner, value, repo) {
  const result = runner(['variable', 'set', HOLD_VARIABLE, ...repoArgs(repo)], { input: value });
  if (!result.error && result.status === 0) return { state: 'set', detail: '' };
  return explain(result);
}

/** Remote half of `off`: delete the variable; "already absent" counts as cleared. */
function clearRemote(runner, repo) {
  const result = runner(['variable', 'delete', HOLD_VARIABLE, ...repoArgs(repo)]);
  if (!result.error && result.status === 0) return { state: 'cleared', detail: '' };
  const verdict = explain(result);
  if (verdict.state === 'failed' && /not found|HTTP 404|could not find/i.test(verdict.detail)) {
    return { state: 'absent', detail: 'the variable was already absent' };
  }
  return verdict;
}

/** Remote half of `status`: read the variable. */
function readRemote(runner, repo) {
  const result = runner(['variable', 'get', HOLD_VARIABLE, ...repoArgs(repo)]);
  if (!result.error && result.status === 0) {
    const text = result.stdout.trim();
    let value = text;
    try {
      value = JSON.parse(text);
    } catch {
      // a hand-set plain value is still a hold
    }
    return { state: 'set', value, detail: '' };
  }
  const verdict = explain(result);
  if (verdict.state === 'failed' && /not found|HTTP 404|could not find/i.test(verdict.detail)) {
    return { state: 'absent', value: null, detail: '' };
  }
  return { ...verdict, value: null };
}

export function holdOn(request, deps = {}) {
  const env = deps.env ?? process.env;
  const file = deps.file ?? holdFile(env);
  const runner = deps.runner ?? ghRunner;
  const now = deps.now ?? Date.now;
  const wave = request.wave ?? '';
  if (!WAVE_NAME.test(wave))
    throw new HoldError('--wave <name> is required (letters, digits, dot, dash, underscore)', 1);
  const reason = cleanReason(request.reason);
  if (!reason) throw new HoldError('--reason "<why>" is required', 1);
  let slices;
  if (request.slices !== undefined) {
    slices = Number(request.slices);
    if (!Number.isInteger(slices) || slices < 1 || slices > 99)
      throw new HoldError('--slices must be a number 1..99', 1);
  }
  const existing = readLocal(file);
  if (existing && !existing.corrupt && existing.wave !== wave && !request.force) {
    throw new HoldError(
      `wave "${existing.wave}" already holds deploys (${existing.reason}); finish it with "off", or pass --force`,
      3,
    );
  }
  const record = {
    wave,
    reason,
    ...(slices === undefined ? {} : { slices }),
    since: new Date(now()).toISOString(),
  };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  const remote = request.localOnly
    ? { state: 'skipped', detail: '--local-only' }
    : setRemote(runner, JSON.stringify(record), request.repo);
  return { local: 'written', file, record, remote };
}

export function holdOff(request, deps = {}) {
  const env = deps.env ?? process.env;
  const file = deps.file ?? holdFile(env);
  const runner = deps.runner ?? ghRunner;
  const existing = readLocal(file);
  if (
    request.wave !== undefined &&
    existing &&
    !existing.corrupt &&
    existing.wave !== request.wave &&
    !request.force
  ) {
    throw new HoldError(
      `the hold belongs to wave "${existing.wave}", not "${request.wave}"; pass --force to clear it`,
      3,
    );
  }
  rmSync(file, { force: true });
  const remote = request.localOnly
    ? { state: 'skipped', detail: '--local-only' }
    : clearRemote(runner, request.repo);
  return { local: existing ? 'removed' : 'absent', file, previous: existing, remote };
}

export function holdStatus(request, deps = {}) {
  const env = deps.env ?? process.env;
  const file = deps.file ?? holdFile(env);
  const runner = deps.runner ?? ghRunner;
  const local = readLocal(file);
  const remote = request.localOnly
    ? { state: 'skipped', value: null, detail: '--local-only' }
    : readRemote(runner, request.repo);
  const remoteOn = remote.state === 'set';
  const knownRemote = remote.state === 'set' || remote.state === 'absent';
  return { file, local, remote, consistent: knownRemote ? Boolean(local) === remoteOn : null };
}

function remoteLine(remote, verb) {
  if (remote.state === 'set' || remote.state === 'cleared')
    return `remote variable ${HOLD_VARIABLE}: ${verb}`;
  if (remote.state === 'absent')
    return `remote variable ${HOLD_VARIABLE}: ${remote.detail || 'absent'}`;
  if (remote.state === 'skipped')
    return `remote variable ${HOLD_VARIABLE}: skipped (${remote.detail})`;
  return `remote variable ${HOLD_VARIABLE}: NOT ${verb === 'set' ? 'set' : 'cleared'} (${remote.detail}). Only the local file changed.`;
}

const REMOTE_OK = new Set(['set', 'cleared', 'absent', 'skipped']);

export async function main(argv, io = {}) {
  const out = io.out ?? ((text) => process.stdout.write(text));
  const err = io.err ?? ((text) => process.stderr.write(text));
  const [command, ...rest] = argv;
  try {
    if (!command || command === '--help' || command === '-h') {
      out(`${USAGE}\n`);
      return command ? 0 : 1;
    }
    let args = rest;
    let json;
    let force;
    let localOnly;
    let wave;
    let reason;
    let slices;
    let repo;
    // Options first: a value such as --reason "no --force here" must not be read as a flag.
    [wave, args] = takeOption(args, '--wave');
    [reason, args] = takeOption(args, '--reason');
    [slices, args] = takeOption(args, '--slices');
    [repo, args] = takeOption(args, '--repo');
    [json, args] = takeFlag(args, '--json');
    [force, args] = takeFlag(args, '--force');
    [localOnly, args] = takeFlag(args, '--local-only');
    if (args.length > 0) throw new HoldError(`unexpected argument "${args[0]}"\n${USAGE}`, 1);
    const deps = io.deps ?? {};

    if (command === 'on') {
      const result = holdOn({ wave, reason, slices, force, localOnly, repo }, deps);
      if (json) out(`${JSON.stringify(result, null, 2)}\n`);
      else {
        out(`deploy hold ON: wave ${result.record.wave} (${result.record.reason})\n`);
        out(`local file ${result.file}: written\n${remoteLine(result.remote, 'set')}\n`);
      }
      if (!REMOTE_OK.has(result.remote.state)) {
        err('slice:hold: the remote flag was NOT set, so CI cannot see this hold.\n');
        return EXIT_PARTIAL;
      }
      return 0;
    }

    if (command === 'off') {
      const result = holdOff({ wave, force, localOnly, repo }, deps);
      if (json) out(`${JSON.stringify(result, null, 2)}\n`);
      else {
        out(
          `deploy hold OFF\nlocal file ${result.file}: ${result.local}\n${remoteLine(result.remote, 'cleared')}\n`,
        );
      }
      if (!REMOTE_OK.has(result.remote.state)) {
        err('slice:hold: the remote flag was NOT cleared; deploys may still be held in CI.\n');
        return EXIT_PARTIAL;
      }
      return 0;
    }

    if (command === 'status') {
      const result = holdStatus({ localOnly, repo }, deps);
      if (json) {
        out(`${JSON.stringify(result, null, 2)}\n`);
        return 0;
      }
      const local = result.local
        ? result.local.corrupt
          ? 'present but unreadable'
          : `ON wave ${result.local.wave} since ${result.local.since} (${result.local.reason})`
        : 'off';
      out(`local file ${result.file}: ${local}\n`);
      const remote = result.remote;
      const remoteText =
        remote.state === 'set'
          ? `ON ${typeof remote.value === 'object' ? `wave ${remote.value.wave} (${remote.value.reason})` : remote.value}`
          : remote.state === 'absent'
            ? 'off (variable not set)'
            : remote.state === 'skipped'
              ? 'not checked (--local-only)'
              : `unknown (${remote.detail})`;
      out(`remote variable ${HOLD_VARIABLE}: ${remoteText}\n`);
      if (result.consistent === false)
        out('MISMATCH: the local file and the remote variable disagree.\n');
      return 0;
    }

    err(`slice:hold: unknown command "${command}"\n${USAGE}\n`);
    return 1;
  } catch (error) {
    if (error instanceof HoldError) {
      err(`slice:hold: ${error.message}\n`);
      return error.code;
    }
    throw error;
  }
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(`slice:hold: ${error?.stack ?? error}\n`);
      process.exit(1);
    },
  );
}
