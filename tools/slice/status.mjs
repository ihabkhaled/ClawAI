#!/usr/bin/env node
// slice:status — the reconciler. Compares the local ledger with what git and
// GitHub actually hold and prints every disagreement. A batch of slices is
// never "done" while this exits 1.
//
//   node tools/slice/status.mjs [--json] [--no-gh] [--no-remote] [--stuck-hours N] [--base origin/main]
//
// Exit 0 only when every slice is MERGED / ABANDONED, or PARKED with a stated
// reason, and nothing else disagrees. Exit 1 otherwise (or when the ledger is
// unreadable). `gh` and the remote are optional inputs: without them the
// report is git-only and says so.
import { parseArgs } from 'node:util';

import { isMain } from '../lib/repo.mjs';

import { defaultGh, failedChecks, listSlicePrs } from './lib/gh.mjs';
import {
  gitLines,
  isAncestor,
  listWorktrees,
  mainRepoRoot,
  normalizePath,
  resolveRef,
  runGit,
} from './lib/git-run.mjs';
import { TERMINAL_STATES, branchFor, ledgerPathFor, readLedger } from './lib/ledger-store.mjs';

export const STUCK_AFTER_MS = 2 * 60 * 60 * 1000;
const BRANCH_PREFIX = 'slice/';
const WORKTREE_DIR_NAME = 'claw-slices';

function nameOf(branch) {
  return branch.startsWith(BRANCH_PREFIX) ? branch.slice(BRANCH_PREFIX.length) : null;
}

function formatAge(ms) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 48
    ? `${hours}h${String(minutes % 60).padStart(2, '0')}m`
    : `${Math.floor(hours / 24)}d`;
}

function readRemoteHeads(repoRoot, remote) {
  const result = runGit(['ls-remote', '--heads', remote, `${BRANCH_PREFIX}*`], { cwd: repoRoot });
  if (result.status !== 0) {
    return {
      available: false,
      reason: result.stderr.trim().split(/\r?\n/)[0] || 'ls-remote failed',
      heads: [],
    };
  }
  const heads = result.stdout
    .split(/\r?\n/)
    .map((line) => line.split('\t')[1])
    .filter((ref) => ref?.startsWith('refs/heads/'))
    .map((ref) => ref.slice('refs/heads/'.length));
  return { available: true, reason: null, heads };
}

function bestPrPerBranch(prs) {
  const best = new Map();
  for (const pr of prs) {
    const current = best.get(pr.branch);
    const better =
      !current ||
      (pr.state === 'OPEN' && current.state !== 'OPEN') ||
      (pr.state === current.state && pr.number > current.number);
    if (better) best.set(pr.branch, pr);
  }
  return best;
}

/**
 * Reconcile the ledger with git and GitHub. Pure of console output; returns the report.
 * `gh` is `(args, { cwd }) => { status, stdout, stderr }`, or null to skip GitHub.
 */
export function reconcile({
  repoRoot,
  now = Date.now,
  gh = defaultGh,
  stuckMs = STUCK_AFTER_MS,
  base = 'origin/main',
  remote = 'origin',
  checkRemote = true,
} = {}) {
  const ledger = readLedger(ledgerPathFor(repoRoot));
  const entries = Object.values(ledger.slices);
  const findings = [];
  const notes = [];
  const find = (code, subject, message) => findings.push({ code, subject, message });

  // (a) worktrees
  const worktrees = listWorktrees({ cwd: repoRoot }).filter((item) => !item.prunable);
  const sliceWorktrees = worktrees.filter(
    (item) =>
      item.branch?.startsWith(`refs/heads/${BRANCH_PREFIX}`) ||
      normalizePath(item.path).split('/').slice(-2, -1)[0] === WORKTREE_DIR_NAME,
  );
  const worktreeByName = new Map();
  for (const item of sliceWorktrees) {
    const byBranch = item.branch ? nameOf(item.branch.replace('refs/heads/', '')) : null;
    const byPath = entries.find(
      (entry) => normalizePath(entry.worktreePath) === normalizePath(item.path),
    );
    const owner = byPath?.name ?? byBranch;
    if (owner && ledger.slices[owner]) worktreeByName.set(owner, item);
    else
      find(
        'ORPHAN_WORKTREE',
        item.path,
        `worktree ${item.path} (${item.branch ?? 'detached'}) has no ledger entry`,
      );
  }

  // local + remote branches
  const localBranches = new Set(
    gitLines(['for-each-ref', '--format=%(refname:short)', `refs/heads/${BRANCH_PREFIX}`], {
      cwd: repoRoot,
    }),
  );
  const remoteInfo = checkRemote
    ? readRemoteHeads(repoRoot, remote)
    : { available: false, reason: 'remote check skipped', heads: [] };
  if (!remoteInfo.available) notes.push(`remote branches not checked: ${remoteInfo.reason}`);
  const remoteBranches = new Set(remoteInfo.heads);

  // (b) pull requests
  const prInfo = gh
    ? listSlicePrs(gh, { cwd: repoRoot })
    : { available: false, reason: 'gh skipped', prs: [] };
  if (!prInfo.available) notes.push(`GitHub not checked, git-only report: ${prInfo.reason}`);
  const prByBranch = bestPrPerBranch(prInfo.prs);
  const finishedRemote = new Set(
    prInfo.prs.filter((pr) => pr.state !== 'OPEN').map((pr) => pr.branch),
  );

  for (const branch of localBranches) {
    if (!ledger.slices[nameOf(branch)]) {
      find('ORPHAN_BRANCH', branch, `local branch ${branch} has no ledger entry`);
    }
  }
  for (const branch of remoteBranches) {
    if (ledger.slices[nameOf(branch)]) continue;
    // A merged or closed PR leaves its head branch behind when GitHub does not delete it: not a live slice.
    if (finishedRemote.has(branch) && !localBranches.has(branch)) continue;
    find(
      'ORPHAN_REMOTE_BRANCH',
      `${remote}/${branch}`,
      `remote branch ${remote}/${branch} has no ledger entry`,
    );
  }
  for (const pr of prInfo.prs) {
    if (pr.state === 'OPEN' && !ledger.slices[nameOf(pr.branch) ?? '']) {
      find(
        'ORPHAN_PR',
        `#${pr.number}`,
        `open PR #${pr.number} (${pr.branch}) has no ledger entry`,
      );
    }
  }

  const baseSha = resolveRef(base, { cwd: repoRoot });
  if (baseSha === null)
    notes.push(
      `${base} does not resolve: unmerged-commit counts unavailable (git fetch origin main)`,
    );

  // ledger entries against the above
  const rows = [];
  const nowMs = now();
  for (const entry of entries) {
    const branch = branchFor(entry.name);
    const terminal = TERMINAL_STATES.includes(entry.state);
    const hasWorktree = worktreeByName.has(entry.name);
    const hasLocal = localBranches.has(branch);
    const hasRemote = remoteInfo.available ? remoteBranches.has(branch) : null;
    const pr = prByBranch.get(branch) ?? null;
    const ageMs = nowMs - Date.parse(entry.updatedAt);
    let ahead = null;
    if (hasLocal && baseSha) {
      const count = runGit(['rev-list', '--count', `${baseSha}..${branch}`], { cwd: repoRoot });
      ahead = count.status === 0 ? Number(count.stdout.trim()) : null;
    }
    rows.push({
      name: entry.name,
      state: entry.state,
      owner: entry.owner,
      ageMs,
      worktree: hasWorktree,
      localBranch: hasLocal,
      remoteBranch: hasRemote,
      ahead,
      prNumber: entry.prNumber,
      pr: pr ? { number: pr.number, state: pr.state, url: pr.url } : null,
    });

    if (!terminal) {
      if (entry.state !== 'PARKED' && !hasWorktree) {
        find(
          'MISSING_WORKTREE',
          entry.name,
          `${entry.name} (${entry.state}) has no worktree at ${entry.worktreePath}`,
        );
      }
      if (!hasLocal && hasRemote !== true) {
        find(
          'MISSING_BRANCH',
          entry.name,
          `${entry.name} (${entry.state}) has no branch ${branch}`,
        );
      }
      if (entry.state !== 'PARKED' && ageMs > stuckMs) {
        find(
          'STUCK',
          entry.name,
          `${entry.name} has been ${entry.state} for ${formatAge(ageMs)} (limit ${formatAge(stuckMs)})`,
        );
      }
    }
    if (prInfo.available) {
      if (pr?.state === 'MERGED' && entry.state !== 'MERGED' && entry.state !== 'ABANDONED') {
        find(
          'PR_MERGED_NOT_RECORDED',
          entry.name,
          `PR #${pr.number} of ${entry.name} is merged but the ledger says ${entry.state}`,
        );
      } else if (pr?.state === 'CLOSED' && entry.state === 'PR_OPEN') {
        find(
          'PR_CLOSED_NOT_RECORDED',
          entry.name,
          `PR #${pr.number} of ${entry.name} was closed without merging but the ledger says PR_OPEN`,
        );
      } else if (entry.state === 'MERGED' && pr && pr.state !== 'MERGED') {
        find(
          'LEDGER_MERGED_PR_NOT',
          entry.name,
          `ledger says ${entry.name} is MERGED but PR #${pr.number} is ${pr.state}`,
        );
      } else if (entry.state === 'PR_OPEN' && !pr) {
        find(
          'PR_NOT_FOUND',
          entry.name,
          `ledger says ${entry.name} is PR_OPEN (#${entry.prNumber}) but no labelled PR has head ${branch}`,
        );
      }
      if (pr && entry.prNumber && pr.number !== entry.prNumber && pr.state === 'OPEN') {
        find(
          'PR_NUMBER_MISMATCH',
          entry.name,
          `${entry.name} records PR #${entry.prNumber} but the open PR is #${pr.number}`,
        );
      }
    }
    if (
      entry.state === 'MERGED' &&
      hasLocal &&
      baseSha &&
      !isAncestor(branch, baseSha, { cwd: repoRoot }) &&
      !(prInfo.available && pr?.state === 'MERGED')
    ) {
      find(
        'UNVERIFIED_MERGE',
        entry.name,
        `${entry.name} is MERGED in the ledger, its branch has commits not in ${base}, and no merged PR confirms it`,
      );
    }
  }

  // failed required checks on open PRs
  if (prInfo.available) {
    for (const pr of prInfo.prs.filter((item) => item.state === 'OPEN')) {
      const failed = failedChecks(gh, pr, { cwd: repoRoot });
      if (failed.names.length > 0) {
        const scope = failed.required ? 'required checks' : 'checks (required status unknown)';
        const name = nameOf(pr.branch) ?? `#${pr.number}`;
        find(
          'PR_CHECKS_FAILED',
          name,
          `PR #${pr.number} has failed ${scope}: ${failed.names.join(', ')}`,
        );
      }
    }
  }

  // The ledger schema guarantees a PARKED entry carries its reason, so PARKED is "reported".
  const parked = entries.filter((entry) => entry.state === 'PARKED').map((entry) => entry.name);
  const open = entries
    .filter((entry) => !TERMINAL_STATES.includes(entry.state) && entry.state !== 'PARKED')
    .map((entry) => entry.name);
  const blocking = new Set(open);
  for (const finding of findings) {
    blocking.add(ledger.slices[finding.subject] ? finding.subject : `orphan:${finding.subject}`);
  }
  const blockers = [...blocking];

  let verdict;
  if (blockers.length > 0) {
    verdict = `SLICES: ${blockers.length} OPEN (${blockers.join(', ')})`;
  } else if (parked.length > 0) {
    verdict = `SLICES: ALL MERGED (${parked.length} PARKED: ${parked.join(', ')})`;
  } else {
    verdict = 'SLICES: ALL MERGED';
  }

  return {
    generatedAt: new Date(nowMs).toISOString(),
    ghAvailable: prInfo.available,
    remoteAvailable: remoteInfo.available,
    notes,
    slices: rows,
    findings,
    open,
    parked,
    verdict,
    exitCode: blockers.length > 0 ? 1 : 0,
  };
}

/** Human-readable report. */
export function formatReport(report) {
  const lines = [];
  for (const note of report.notes) lines.push(`note: ${note}`);
  for (const row of report.slices) {
    const where = [
      row.worktree ? 'worktree' : 'no-worktree',
      row.localBranch ? 'branch' : 'no-branch',
      row.remoteBranch === null ? 'remote:?' : row.remoteBranch ? 'pushed' : 'not-pushed',
    ].join(' ');
    const ahead = row.ahead === null ? '' : ` +${row.ahead}`;
    const pr = row.pr
      ? ` PR #${row.pr.number} ${row.pr.state}`
      : row.prNumber
        ? ` PR #${row.prNumber}?`
        : '';
    lines.push(`  ${row.name}  ${row.state}  ${formatAge(row.ageMs)}  ${where}${ahead}${pr}`);
  }
  if (report.slices.length === 0) lines.push('  (no slices in the ledger)');
  for (const finding of report.findings) lines.push(`PROBLEM ${finding.code}: ${finding.message}`);
  lines.push(report.verdict);
  return lines.join('\n');
}

const OPTIONS = {
  json: { type: 'boolean' },
  'no-gh': { type: 'boolean' },
  'no-remote': { type: 'boolean' },
  'stuck-hours': { type: 'string' },
  base: { type: 'string' },
};

/** CLI body; returns the process exit code. */
export function runCli(
  argv,
  { cwd = process.cwd(), out = console.log, err = console.error, ...deps } = {},
) {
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
  const stuckHours = values['stuck-hours'] === undefined ? null : Number(values['stuck-hours']);
  if (stuckHours !== null && !(stuckHours > 0)) {
    err('Usage error: --stuck-hours must be a positive number');
    return 2;
  }
  try {
    const report = reconcile({
      repoRoot: deps.repoRoot ?? mainRepoRoot(cwd),
      stuckMs: stuckHours === null ? STUCK_AFTER_MS : stuckHours * 3_600_000,
      base: values.base,
      checkRemote: !values['no-remote'],
      ...deps,
      gh: values['no-gh'] ? null : (deps.gh ?? defaultGh),
    });
    out(values.json ? JSON.stringify(report, null, 2) : formatReport(report));
    return report.exitCode;
  } catch (error) {
    err(`Blocked: ${error.message}`);
    return 1;
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = runCli(process.argv.slice(2));
}
