// Shared pieces of the lanes: tunables, a clean slate between scenarios, the checks, and the money and report judge.
import * as rig from './rig.mjs';
import { startWriter } from './writer.mjs';

export const results = [];
export function record(lane, name, passed, detail = {}) {
  const row = { lane, name, passed, ...detail };
  results.push(row);
  console.log(
    `${passed ? 'PASS' : 'FAIL'}  ${lane} ${name}${passed ? '' : `  ${JSON.stringify(detail)}`}`,
  );
  return passed;
}

/** Writes registry settings (rule 76 keys) straight into the table, as an admin's save would. */
export function setTunables(map) {
  for (const [key, value] of Object.entries(map)) {
    rig.psql(
      `insert into tunable_settings (id, key, value, version, updated_at) values (gen_random_uuid()::text, '${key}', '${value}', 1, now())
       on conflict (key) do update set value = excluded.value, version = tunable_settings.version + 1, updated_at = now()`,
    );
  }
}

/** Small, quick jobs: the lanes test the machinery, not the web's size. Every number here is a registry value or a start cap. */
export const FAST = {
  'research.deepWorker.tickMs': 1000,
  'research.deepWorker.leaseMs': 30_000,
  'research.deepWorker.backoffBaseMs': 5000,
  'research.deepWorker.backoffMaxMs': 60_000,
  'research.deepHandover.retryMinutes': 1,
  'research.deepHandover.sweepSeconds': 5,
  'research.deepAdmission.settlementRetrySeconds': 10,
  'research.deepAdmission.admissionStaleSeconds': 60,
  // The host's load average is shared by every container on this PC; a busy desktop must not pause the lane's worker (1000 is the setting's off position).
  'research.deepWorker.loadPausePercent': 1000,
};
export const SMALL_JOB = { maxQueries: 8, maxPages: 6, maxMinutes: 6 };

export async function waitUntil(label, probe, timeoutMs = 300_000, everyMs = 1500) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > until) throw new Error(`timeout: ${label}`);
    await rig.sleep(everyMs);
  }
}

export async function ensureHealthy() {
  for (const name of ['pg', 'redis', 'rabbit']) {
    if (!rig.containerRunning(name)) rig.tryDocker(['start', rig.N(name)]);
  }
  await waitUntil(
    'pg',
    () => rig.tryDocker(['exec', rig.N('pg'), 'pg_isready', '-U', 'postgres']) !== null,
    60_000,
  );
  await waitUntil(
    'rabbit',
    () =>
      rig.tryDocker(['exec', '-u', 'rabbitmq', rig.N('rabbit'), 'rabbitmqctl', 'await_startup']) !==
      null,
    120_000,
  );
}

let appliedTunables = null;

/** The same starting point for every scenario. Returns the report writer stand-in. */
export async function cleanSlate({ tunables = {}, writer: writerOptions = {} } = {}) {
  for (const name of ['wa', 'wb', 'wc', 'wd', 'we']) rig.removeContainer(name);
  await ensureHealthy();
  rig.psql('truncate research_jobs, research_job_sources, research_cost_entries cascade');
  await rig.fakes('/reset', 'POST');
  await rig.fakes('/mode', 'POST', {
    authDown: false,
    authLatencyMs: 0,
    modelCandidate: 'gpt-fake-good',
    modelDown: false,
  });
  await rig.world('/chaos', 'POST', { failRatio: 0, pageDelayMs: 0, vendor: null });
  // The world MERGES a mode; only reset?all=1 clears one a previous scenario set.
  await rig.world('/reset?all=1', 'POST');
  rig.tryDocker([
    'exec',
    '-u',
    'rabbitmq',
    rig.N('rabbit'),
    'rabbitmqctl',
    'purge_queue',
    'drfin-writer',
  ]);
  rig.docker(['exec', rig.N('redis'), 'redis-cli', 'flushall']);
  // The API caches registry values for a while, so a changed set means a fresh API (workers are new per scenario anyway).
  const wanted = JSON.stringify({ ...FAST, ...tunables });
  rig.psql("delete from tunable_settings where key like 'research.%'");
  setTunables({ ...FAST, ...tunables });
  if (wanted !== appliedTunables) {
    await rig.startApi();
    appliedTunables = wanted;
  }
  const saved = await rig.setSettings({
    enabled: true,
    maxConcurrentJobs: 1,
    maxQueuedJobs: 50,
    maxActiveJobsPerUser: 1,
    platformJobsPerDay: 500,
    searchIntervalMs: 500,
  });
  if (saved.status >= 300)
    throw new Error(`admin settings refused: ${saved.status} ${JSON.stringify(saved.json)}`);
  return startWriter(writerOptions);
}

export const jobRow = (id) =>
  rig.query(`select * from research_jobs where id = '${id}'`)[0] ?? null;

/**
 * What every scenario must hold at the end: the job ended, its count and price were settled exactly once and the way
 * its result says, auth-service saw no contradiction and no double charge, and at most one report was saved.
 */
export async function judge(
  lane,
  name,
  jobId,
  writer,
  { expectReport = null, settleTimeoutMs = 240_000 } = {},
) {
  const problems = [];
  let job = jobRow(jobId);
  try {
    job = await waitUntil(
      'settled',
      () => {
        const row = jobRow(jobId);
        return rig.TERMINAL.has(row?.status) && row.settledAt !== null ? row : null;
      },
      settleTimeoutMs,
      2000,
    );
  } catch {
    problems.push(`not ended and settled: status=${job?.status} settledAt=${job?.settledAt}`);
  }
  const state = await rig.fakes('/state');
  const hold = state.holds.find((h) => h.requestId === job?.requestKey);
  const reportSaved =
    job?.reportMarkdown !== null && job?.reportMarkdown !== undefined && job.reportMarkdown !== '';
  if (hold === undefined) problems.push('auth-service holds no admission for the job');
  else {
    if (hold.state === 'HELD')
      problems.push('the hold is still open (neither charged nor refunded)');
    if (hold.charged > 1) problems.push(`charged ${hold.charged} times`);
    const completed = job?.status === 'COMPLETED' || job?.status === 'COMPLETED_PARTIAL';
    if (completed && reportSaved && hold.state === 'RELEASED')
      problems.push('a delivered report was refunded');
    if (completed && !reportSaved && hold.state === 'CONSUMED')
      problems.push('charged for a job with no report');
    if (job?.status === 'FAILED' && hold.state === 'CONSUMED')
      problems.push('charged for a failed job');
  }
  if (state.contradictions.length > 0)
    problems.push(`contradicting settlements: ${JSON.stringify(state.contradictions)}`);
  const applied = writer.appliedFor(jobId);
  if (applied > 1) problems.push(`${applied} reports were applied`);
  if (expectReport === true && !reportSaved) problems.push('expected a report, none saved');
  if (expectReport === false && reportSaved) problems.push('expected no report');
  const detail = {
    status: job?.status,
    stopReason: job?.stopReason,
    resumes: job?.resumeCount,
    queries: job?.queriesUsed,
    pagesRead: job?.pagesRead,
    sources: job?.sourcesFound,
    notes: job?.notesWritten,
    hold: hold?.state,
    charged: hold?.charged,
    reportApplied: applied,
    messages: writer.messagesFor(jobId),
    problems,
  };
  record(lane, name, problems.length === 0, detail);
  if (problems.length > 0) {
    for (const worker of ['wa', 'wb']) {
      const lines = rig
        .logsOf(worker)
        .split('\n')
        .filter((line) => /WARN|ERROR|failed|breaker/iu.test(line))
        .slice(-14);
      if (lines.length > 0)
        console.log(
          `      --- ${worker} log (last warnings) ---\n${lines.map((l) => `      ${l.slice(0, 230)}`).join('\n')}`,
        );
    }
  }
  return { job, hold, detail };
}

export function summary(extra = {}) {
  const failed = results.filter((r) => !r.passed);
  console.log(
    JSON.stringify({
      total: results.length,
      passed: results.length - failed.length,
      failed: failed.length,
      ...extra,
    }),
  );
  return failed.length === 0 ? 0 : 1;
}
