// GitHub access for the slice tooling, through the `gh` CLI only. Every call
// goes through an injectable runner `(args) => { status, stdout, stderr }`, so
// tests never reach the network and a missing `gh` degrades to git-only output.
import { spawnSync } from 'node:child_process';

/** The real runner. A missing/unrunnable gh is reported as `unavailable`, never thrown. */
export function defaultGh(args, { cwd } = {}) {
  const result = spawnSync('gh', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    timeout: 60_000,
  });
  if (result.error) {
    return { status: null, stdout: '', stderr: String(result.error.message), unavailable: true };
  }
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

const FAILED_CONCLUSIONS = new Set([
  'FAILURE',
  'TIMED_OUT',
  'CANCELLED',
  'STARTUP_FAILURE',
  'ACTION_REQUIRED',
]);
const FAILED_STATES = new Set(['FAILURE', 'ERROR']);
const FAILED_BUCKETS = new Set(['fail', 'cancel']);

function parseJsonArray(text) {
  try {
    const value = JSON.parse(text);
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Pull requests carrying the `slice` label, any state.
 * Returns { available, reason, prs: [{ number, branch, state, isDraft, url, rollup }] }.
 */
export function listSlicePrs(gh, { cwd } = {}) {
  const result = gh(
    [
      'pr',
      'list',
      '--label',
      'slice',
      '--state',
      'all',
      '--limit',
      '200',
      '--json',
      'number,headRefName,state,isDraft,url,statusCheckRollup',
    ],
    { cwd },
  );
  if (result.unavailable || result.status !== 0) {
    const reason = (result.stderr || 'gh failed').trim().split(/\r?\n/)[0];
    return { available: false, reason, prs: [] };
  }
  const rows = parseJsonArray(result.stdout);
  if (rows === null) return { available: false, reason: 'gh returned unreadable JSON', prs: [] };
  return {
    available: true,
    reason: null,
    prs: rows.map((row) => ({
      number: row.number,
      branch: row.headRefName,
      state: row.state,
      isDraft: Boolean(row.isDraft),
      url: row.url ?? null,
      rollup: Array.isArray(row.statusCheckRollup) ? row.statusCheckRollup : [],
    })),
  };
}

function rollupFailures(rollup) {
  return rollup
    .filter((check) => FAILED_CONCLUSIONS.has(check.conclusion) || FAILED_STATES.has(check.state))
    .map((check) => check.name ?? check.context ?? 'unnamed check');
}

/**
 * Names of failed checks on an open PR. Asks gh for the REQUIRED checks first;
 * when the repository reports none (or gh cannot say) it falls back to every
 * failed check in the status rollup and marks the answer `required: false`.
 */
export function failedChecks(gh, pr, { cwd } = {}) {
  const result = gh(
    ['pr', 'checks', String(pr.number), '--required', '--json', 'name,bucket,state'],
    {
      cwd,
    },
  );
  const rows = parseJsonArray(result.stdout ?? '');
  if (rows !== null) {
    const failed = rows
      .filter((row) => FAILED_BUCKETS.has(row.bucket) || FAILED_STATES.has(row.state))
      .map((row) => row.name);
    return { names: failed, required: true };
  }
  return { names: rollupFailures(pr.rollup), required: false };
}
