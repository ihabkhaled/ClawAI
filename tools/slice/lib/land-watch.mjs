// `slice:land --watch`: poll the PR until it merges, a check fails, or the cap is reached.
// Bounded by design: one poll per interval, a hard cap per wait, never an open-ended loop.
import { excerpt } from './land-runner.mjs';
import { AUTOMERGE_OFF_NOTE, autoMergeEnabled } from './land-pr.mjs';

export const POLL_INTERVAL_MS = 60_000;
export const WATCH_CAP_MS = 40 * 60_000;
export const EXIT_RED = 3;
export const EXIT_TIMEOUT = 4;
export const EXIT_CLOSED = 5;
const FAILED_BUCKETS = new Set(['fail', 'cancel']);
const FAILED_LOG_LINES = 25;

function tryJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function prState({ run, cwd, env, number }) {
  const r = await run('gh', ['pr', 'view', String(number), '--json', 'state,mergedAt,headRefOid'], {
    cwd,
    env,
  });
  return r.status === 0 ? tryJson(r.stdout) : null;
}

/** `gh pr checks` exits 8 while checks are pending, so the JSON is read whatever the status. */
async function prChecks({ run, cwd, env, number }) {
  const r = await run('gh', ['pr', 'checks', String(number), '--json', 'name,bucket,state,link'], {
    cwd,
    env,
  });
  const parsed = tryJson(r.stdout);
  return Array.isArray(parsed) ? parsed : [];
}

async function printFailures({ run, cwd, env, log, failed }) {
  log(`CI is red: ${failed.map((c) => c.name).join(', ')}`);
  const seen = new Set();
  for (const check of failed) {
    const runId = /\/actions\/runs\/(\d+)/u.exec(check.link ?? '')?.[1];
    if (!runId || seen.has(runId)) continue;
    seen.add(runId);
    const r = await run('gh', ['run', 'view', runId, '--log-failed'], { cwd, env });
    const lines = excerpt(r.stdout || r.stderr, FAILED_LOG_LINES, env);
    log(
      `--- ${check.name} (run ${runId}) first failing log lines ---\n${lines === '' ? '(no log available yet)' : lines}`,
    );
  }
}

/**
 * Watch pull request `number`. `sleep(ms)` and `now()` are injected so tests run on a fake clock.
 * Resolves to { code, state }: 0 merged, 3 red, 4 timeout, 5 closed without merging.
 */
export async function watchPr({
  run,
  cwd,
  env = {},
  number,
  log,
  sleep,
  now,
  intervalMs = POLL_INTERVAL_MS,
  capMs = WATCH_CAP_MS,
}) {
  const deadline = now() + capMs;
  let announcedGreen = false;
  for (;;) {
    const state = await prState({ run, cwd, env, number });
    if (state?.state === 'MERGED') {
      log(`PR #${String(number)} is MERGED`);
      return { code: 0, state: 'MERGED' };
    }
    if (state?.state === 'CLOSED') {
      log(`PR #${String(number)} was closed without merging`);
      return { code: EXIT_CLOSED, state: 'CLOSED' };
    }
    const checks = await prChecks({ run, cwd, env, number });
    const failed = checks.filter((c) => FAILED_BUCKETS.has(c.bucket));
    if (failed.length > 0) {
      await printFailures({ run, cwd, env, log, failed });
      return { code: EXIT_RED, state: 'RED', failed: failed.map((c) => c.name) };
    }
    const pending = checks.filter((c) => c.bucket === 'pending').length;
    if (checks.length > 0 && pending === 0 && !announcedGreen) {
      announcedGreen = true;
      log(
        autoMergeEnabled(env)
          ? `all ${String(checks.length)} checks green on #${String(number)}, waiting for the merge`
          : `all ${String(checks.length)} checks green on #${String(number)}; ${AUTOMERGE_OFF_NOTE}`,
      );
    } else if (!announcedGreen) {
      log(
        `waiting on #${String(number)}: ${String(pending)} of ${String(checks.length)} checks pending`,
      );
    }
    if (now() + intervalMs > deadline) {
      log(
        `stopped waiting after ${String(Math.round(capMs / 60_000))} minutes; run slice:land --watch again to resume`,
      );
      return { code: EXIT_TIMEOUT, state: 'TIMEOUT' };
    }
    await sleep(intervalMs);
  }
}
