#!/usr/bin/env node
// ci:watch - after a push, watch every GitHub workflow run for a commit until it is green.
//
//   node tools/gates/ci-watch.mjs [--sha <sha>] [--with-release]      (npm run ci:watch -- --sha <sha>)
//
// Polls `gh run list --commit <sha>` (authentication is gh's own: GH_TOKEN or `gh auth`; nothing is
// ever printed) until every run for the commit has completed, printing one line per run and per job
// as it changes. A re-run counts by its latest attempt.
//
//   exit 0  every run concluded success, skipped or neutral
//   exit 1  a run failed (job names, the first failing step and the last 40 log lines are printed),
//           or no run ever started for the commit
//   exit 2  gh is unavailable or keeps failing
//   exit 4  the 40-minute cap was reached (the wait is never open-ended)
//
// --with-release also watches the runs the release bot starts after CI is green (event
// workflow_run: release, deploy) for 10 minutes after CI succeeded, when one appears.
//
// A red check is fixed at its root and pushed again; after 3 identical failures change the approach
// (rules/23, rules/77, skills/never-push-a-red-github-check.md).
import { parseArgs } from 'node:util';

import { isMain } from '../lib/repo.mjs';
import { runGit } from '../slice/lib/git-run.mjs';
import { POLL_INTERVAL_MS, WATCH_CAP_MS } from '../slice/lib/land-watch.mjs';
import { createProcessRunner, scrub } from '../slice/lib/land-runner.mjs';

export const EXIT_RED = 1;
export const EXIT_GH = 2;
export const EXIT_TIMEOUT = 4;
export const LOG_TAIL_LINES = 40;
// ten minutes in milliseconds, how long the release bot is awaited after CI is green.
export const RELEASE_WINDOW_MS = 10 * 60_000;
// GitHub registers a run for a push within a couple of minutes; five is generous.
export const NO_RUN_GRACE_MS = 5 * 60_000;
const GH_FAILURES_IN_A_ROW = 3;
const RUN_FIELDS = 'databaseId,workflowName,status,conclusion,attempt,event,url';
const PASSING = new Set(['success', 'skipped', 'neutral']);

const isDone = (run) => run.status === 'completed';
const passes = (run) => PASSING.has(String(run.conclusion ?? '').toLowerCase());
const isRelease = (run) => run.event === 'workflow_run';

function tryJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The last `max` non-empty lines of scrubbed text. */
export function tail(text, max = LOG_TAIL_LINES, env = process.env) {
  return scrub(text, env)
    .split(/\r?\n/u)
    .filter((line) => line.trim() !== '')
    .slice(-max)
    .join('\n');
}

/** One entry per run id, the highest attempt winning: a re-run replaces the run it re-ran. */
export function latestAttempts(rows) {
  const byId = new Map();
  for (const row of rows) {
    const known = byId.get(row.databaseId);
    if (!known || (row.attempt ?? 1) >= (known.attempt ?? 1)) byId.set(row.databaseId, row);
  }
  return [...byId.values()];
}

async function listRuns({ run, cwd, env, sha }) {
  const r = await run(
    'gh',
    ['run', 'list', '--commit', sha, '--limit', '100', '--json', RUN_FIELDS],
    {
      cwd,
      env,
    },
  );
  const rows = r.status === 0 ? tryJson(r.stdout) : null;
  if (!Array.isArray(rows)) {
    return {
      error: (
        scrub(r.stderr || 'gh returned unreadable JSON', env).split(/\r?\n/u)[0] ?? ''
      ).trim(),
    };
  }
  return { runs: latestAttempts(rows) };
}

async function jobsOf({ run, cwd, env, id }) {
  const r = await run('gh', ['run', 'view', String(id), '--json', 'jobs'], { cwd, env });
  const parsed = r.status === 0 ? tryJson(r.stdout) : null;
  return Array.isArray(parsed?.jobs) ? parsed.jobs : [];
}

const stateOf = (item) =>
  item.status === 'completed' ? (item.conclusion ?? 'completed') : item.status;

async function printFailure({ run, cwd, env, log, failed }) {
  for (const { run: item, jobs } of failed) {
    const badJobs = jobs.filter((j) => j.status === 'completed' && !passes(j));
    const names = badJobs.map((j) => j.name);
    const step = badJobs.flatMap((j) => j.steps ?? []).find((s) => s.conclusion === 'failure');
    log(
      `FAILED ${item.workflowName} (run ${String(item.databaseId)}, attempt ${String(item.attempt ?? 1)}): ` +
        `${names.length > 0 ? names.join(', ') : stateOf(item)}` +
        `${step ? `; first failing step: ${step.name}` : ''}`,
    );
    const r = await run('gh', ['run', 'view', String(item.databaseId), '--log-failed'], {
      cwd,
      env,
    });
    let lines = (r.stdout || r.stderr || '').split(/\r?\n/u);
    if (step) {
      // --log-failed lines are "<job>\t<step>\t<time> <text>": keep the first failing step's.
      const own = lines.filter((l) => l.split('\t')[1] === step.name);
      if (own.length > 0) lines = own;
    }
    const text = tail(lines.join('\n'), LOG_TAIL_LINES, env);
    log(
      `--- ${item.workflowName}: last ${String(LOG_TAIL_LINES)} log lines of the failure ---\n${text === '' ? '(no log available yet)' : text}`,
    );
  }
}

/**
 * Watch every workflow run of `sha`. `run`, `sleep` and `now` are injected so tests never reach the
 * network or wait. Resolves to { code, state }: 0 green, 1 red or no run, 2 gh failing, 4 timeout.
 */
export async function watchCi({
  run,
  cwd,
  env = {},
  sha,
  log,
  sleep,
  now,
  intervalMs = POLL_INTERVAL_MS,
  capMs = WATCH_CAP_MS,
  withRelease = false,
  releaseWindowMs = RELEASE_WINDOW_MS,
  noRunGraceMs = NO_RUN_GRACE_MS,
}) {
  const started = now();
  const deadline = started + capMs;
  const printed = new Map();
  const say = (key, line) => {
    if (printed.get(key) === line) return;
    printed.set(key, line);
    log(line);
  };
  let ghFailures = 0;
  let ciGreenAt = null;

  for (;;) {
    const listed = await listRuns({ run, cwd, env, sha });
    if (listed.error !== undefined) {
      ghFailures += 1;
      log(
        `gh run list failed (${String(ghFailures)}/${String(GH_FAILURES_IN_A_ROW)}): ${listed.error}`,
      );
      if (ghFailures >= GH_FAILURES_IN_A_ROW) return { code: EXIT_GH, state: 'GH_UNAVAILABLE' };
    } else {
      ghFailures = 0;
      const watched = listed.runs.filter((r) => withRelease || !isRelease(r));
      if (watched.length === 0) {
        if (now() - started >= noRunGraceMs) {
          log(
            `no workflow run started for ${sha.slice(0, 12)} within ${String(Math.round(noRunGraceMs / 60_000))} minutes: that is not a green check`,
          );
          return { code: EXIT_RED, state: 'NO_RUNS' };
        }
        say('none', `waiting for GitHub to start the runs for ${sha.slice(0, 12)}`);
      } else {
        const detailed = [];
        for (const item of watched) {
          const attempt = item.attempt ?? 1;
          say(
            `run:${String(item.databaseId)}`,
            `run ${item.workflowName} (attempt ${String(attempt)}): ${stateOf(item)}`,
          );
          const jobs = await jobsOf({ run, cwd, env, id: item.databaseId });
          for (const job of jobs)
            say(
              `job:${String(item.databaseId)}:${job.name}:${String(attempt)}`,
              `  ${item.workflowName} / ${job.name}: ${stateOf(job)}`,
            );
          detailed.push({ run: item, jobs });
        }
        if (watched.every(isDone)) {
          const failed = detailed.filter(({ run: item }) => !passes(item));
          if (failed.length > 0) {
            await printFailure({ run, cwd, env, log, failed });
            return {
              code: EXIT_RED,
              state: 'RED',
              failed: failed.map(({ run: item }) => item.workflowName),
            };
          }
          if (!withRelease || watched.some(isRelease)) {
            log(`all ${String(watched.length)} workflow run(s) for ${sha.slice(0, 12)} are green`);
            return { code: 0, state: 'GREEN' };
          }
          ciGreenAt ??= now();
          if (now() - ciGreenAt >= releaseWindowMs) {
            log(
              `CI is green; no release run appeared within ${String(Math.round(releaseWindowMs / 60_000))} minutes`,
            );
            return { code: 0, state: 'GREEN' };
          }
          say('release', 'CI is green; waiting for the release run');
        }
      }
    }
    if (now() + intervalMs > deadline) {
      log(
        `stopped waiting after ${String(Math.round(capMs / 60_000))} minutes with runs still pending; run ci:watch again to resume`,
      );
      return { code: EXIT_TIMEOUT, state: 'TIMEOUT' };
    }
    await sleep(intervalMs);
  }
}

function currentSha(cwd) {
  const r = runGit(['rev-parse', 'HEAD'], { cwd });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** `gh run list --commit` matches a full id only, so a short id is expanded first. */
function fullSha(short, cwd) {
  const r = runGit(['rev-parse', '--verify', `${short}^{commit}`], { cwd });
  return r.status === 0 ? r.stdout.trim() : null;
}

async function main() {
  const { values } = parseArgs({
    options: { sha: { type: 'string' }, 'with-release': { type: 'boolean', default: false } },
    allowPositionals: false,
  });
  const cwd = process.cwd();
  const given = values.sha ?? currentSha(cwd);
  const sha = given && given.length < 40 ? (fullSha(given, cwd) ?? given) : given;
  if (!sha || !/^[0-9a-f]{7,40}$/iu.test(sha)) {
    console.error(
      'ci:watch: pass --sha <commit> (a 7-40 character hex id) or run it inside a repository',
    );
    return 2;
  }
  console.log(`ci:watch ${sha.slice(0, 12)}${values['with-release'] ? ' (with release)' : ''}`);
  const { code } = await watchCi({
    run: createProcessRunner(),
    cwd,
    env: process.env,
    sha,
    log: (line) => console.log(scrub(line, process.env)),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    withRelease: values['with-release'],
  });
  return code;
}

if (isMain(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(`ci:watch: ${scrub(error.message, process.env)}`);
      process.exit(2);
    },
  );
}
