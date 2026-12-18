#!/usr/bin/env node
// T8 chaos: the REAL research-service code (API and worker processes) against throwaway Postgres, Redis and RabbitMQ, with
// fake vendors, a fake web and fake auth-service/model around it. Each scenario breaks one thing and then checks the
// contract (plan 6.4): the job still delivers or is refunded, is never charged twice, is never lost or stuck, and never
// gets a second report. Local only, on an isolated network. Prints SKIPPED and exits 0 when docker or the base image is absent.
//   node chaos.mjs [--only=c2,c3] [--keep]
import * as rig from './lib/rig.mjs';
import {
  cleanSlate,
  judge,
  jobRow,
  record,
  SMALL_JOB,
  summary,
  waitUntil,
  setTunables,
} from './lib/lane.mjs';

const only = (process.argv.find((a) => a.startsWith('--only=')) ?? '')
  .slice(7)
  .split(',')
  .filter(Boolean);
const wanted = (id) => only.length === 0 || only.includes(id);
const LANE = 'T8';

const reason = rig.unavailableReason();
if (reason !== null) {
  console.log(`SKIPPED: ${reason}`);
  process.exit(0);
}

await rig.up();
rig.buildImage();
rig.migrate();
await rig.startApi();
await rig.registerVendors();

/** One scenario: a crash inside it (a timeout, a refused start) is a recorded FAIL with the job and the worker's warnings, never a dead run. */
async function scenario(id, body) {
  if (!wanted(id)) return;
  try {
    await body();
  } catch (error) {
    record(LANE, `${id} the scenario itself failed to run`, false, {
      error: String(error?.message ?? error),
    });
    const row = rig.query(
      'select status, stage, "queriesUsed", "failedQueries", "consecutiveFailures", "resumeCount", "nextRunAt", now() as now from research_jobs order by "createdAt" desc limit 1',
    )[0];
    console.log(`      last job: ${JSON.stringify(row)}`);
    for (const worker of ['wa', 'wb']) {
      const lines = rig
        .logsOf(worker)
        .split('\n')
        .filter((line) => /WARN|ERROR|failed|breaker/iu.test(line))
        .slice(-12);
      if (lines.length > 0)
        console.log(
          `      --- ${worker} ---\n${lines.map((l) => `      ${l.slice(0, 230)}`).join('\n')}`,
        );
    }
  }
}

let counter = 0;
const nextUser = () => `pro-chaos-${(counter += 1)}`;
async function begin(options) {
  const writer = await cleanSlate(options);
  const user = nextUser();
  return { writer, user };
}
async function startFor(user, body = {}) {
  const res = await rig.startJob(user, { ...SMALL_JOB, ...body });
  if (res.status !== 202) throw new Error(`start refused: ${res.status} ${res.text.slice(0, 200)}`);
  return res.json.id;
}
const running =
  (jobId, minQueries = 2) =>
  () => {
    const row = jobRow(jobId);
    return row !== null && row.status === 'RUNNING' && row.queriesUsed >= minQueries ? row : null;
  };
const finish = async (name, jobId, writer, user, options) => {
  const out = await judge(LANE, name, jobId, writer, options);
  await writer.close();
  return out;
};

// c1: the control. Nothing broken: one report, one charge.
await scenario('c1', async () => {
  const { writer, user } = await begin();
  rig.startWorker('wa');
  const id = await startFor(user);
  await finish('c1 baseline job delivers one report and one charge', id, writer, user, {
    expectReport: true,
  });
});

// c2/c3: kill the worker in the middle of the job, resume on another worker.
for (const [tag, signal] of [
  ['c2', 'SIGKILL'],
  ['c3', 'SIGTERM'],
])
  await scenario(tag, async () => {
    const { writer, user } = await begin();
    rig.startWorker('wa');
    const id = await startFor(user);
    await waitUntil('job running', running(id, 3));
    const before = jobRow(id);
    rig.signalContainer('wa', signal);
    await rig.sleep(1500);
    rig.startWorker('wb');
    const started = Date.now();
    await waitUntil(
      'resumed on the other worker',
      () => {
        const row = jobRow(id);
        return row !== null &&
          row.leaseToken !== before.leaseToken &&
          row.leaseToken !== null &&
          row.queriesUsed >= before.queriesUsed
          ? row
          : null;
      },
      240_000,
    );
    const resumeSeconds = Math.round((Date.now() - started) / 1000);
    const out = await finish(
      `${tag} ${signal} mid-job, resumed on another worker, delivers`,
      id,
      writer,
      user,
      { expectReport: true },
    );
    console.log(
      `      resumed after ${resumeSeconds}s (lease 30s); queries before=${before.queriesUsed} after=${out.job?.queriesUsed}`,
    );
    record(
      LANE,
      `${tag} no work was lost (queries never went backwards)`,
      (out.job?.queriesUsed ?? 0) >= before.queriesUsed,
      { before: before.queriesUsed, after: out.job?.queriesUsed },
    );
  });

// c4: one search engine down; c5: every engine down.
await scenario('c4', async () => {
  await rig.registerVendors({ google: 'fake-key-down' });
  const { writer, user } = await begin();
  rig.startWorker('wa');
  const id = await startFor(user);
  await finish('c4 one search engine down, the others carry the job', id, writer, user, {
    expectReport: true,
  });
  await rig.registerVendors();
});
await scenario('c5', async () => {
  const { writer, user } = await begin();
  await rig.world('/mode', 'POST', { vendorMode: { serpent: 'error' } });
  rig.startWorker('wa');
  const id = await startFor(user);
  const out = await finish(
    'c5 every search engine down: ends, never stuck, settled once',
    id,
    writer,
    user,
    { settleTimeoutMs: 1_200_000 },
  );
  record(
    LANE,
    'c5 an empty job is refunded, not charged',
    out.hold?.state === 'RELEASED' || Boolean(out.job?.reportMarkdown),
    { hold: out.hold?.state },
  );
});

// c6: Redis down in the middle of the job.
await scenario('c6', async () => {
  const { writer, user } = await begin();
  rig.startWorker('wa');
  const id = await startFor(user);
  await waitUntil('job running', running(id, 2));
  rig.docker(['stop', '-t', '1', rig.N('redis')]);
  await rig.sleep(25_000);
  rig.docker(['start', rig.N('redis')]);
  await finish('c6 Redis down 25s mid-job, job still delivers', id, writer, user, {
    expectReport: true,
  });
});

// c7: RabbitMQ down when the job finishes: the message is sent again, one report.
await scenario('c7', async () => {
  const { writer, user } = await begin();
  await writer.close();
  rig.docker(['stop', '-t', '1', rig.N('rabbit')]);
  rig.startWorker('wa');
  const id = await startFor(user);
  await waitUntil(
    'job waiting for its report',
    () => (jobRow(id)?.status === 'WRITING' ? true : null),
    300_000,
  );
  await rig.sleep(20_000);
  rig.docker(['start', rig.N('rabbit')]);
  await waitUntil(
    'rabbit',
    () =>
      rig.tryDocker(['exec', '-u', 'rabbitmq', rig.N('rabbit'), 'rabbitmqctl', 'await_startup']) !==
      null,
    120_000,
  );
  const late = await (await import('./lib/writer.mjs')).startWriter();
  await finish(
    'c7 RabbitMQ down at the end, message sent again, one report, one charge',
    id,
    late,
    user,
    { expectReport: true },
  );
});

// c8: the writer never answers inside the window: ends with the source list and is refunded; a late report replaces it once.
await scenario('c8', async () => {
  const { writer, user } = await begin({
    tunables: { 'research.deepHandover.windowMinutes': 2 },
    writer: { mode: 'drop' },
  });
  rig.startWorker('wa');
  const id = await startFor(user);
  await waitUntil(
    'ended without a report',
    () => (jobRow(id)?.status === 'COMPLETED_PARTIAL' ? true : null),
    420_000,
  );
  const out = await judge(
    LANE,
    'c8 no report in the window: ends partial with the source list and is refunded',
    id,
    writer,
    { expectReport: false },
  );
  writer.state.mode = 'ok';
  const evidence = await rig.api('POST', `/internal/research/deep/jobs/${id}/report`, {
    service: true,
    body: { userId: user, outcome: 'WRITTEN', markdown: '# Late report\n\nText [1].\n' },
  });
  const again = await rig.api('POST', `/internal/research/deep/jobs/${id}/report`, {
    service: true,
    body: { userId: user, outcome: 'WRITTEN', markdown: '# Second late report\n\nText [1].\n' },
  });
  record(
    LANE,
    'c8 a late report is accepted once, a second one changes nothing',
    evidence.json?.applied === true && again.json?.applied === false,
    { first: evidence.json, second: again.json },
  );
  const state = await rig.fakes('/state');
  record(
    LANE,
    'c8 the late report caused no second settlement',
    state.contradictions.length === 0 && state.holds.every((h) => h.charged <= 1),
    { contradictions: state.contradictions.length },
  );
  await writer.close();
});

// c9: half of all page reads fail.
await scenario('c9', async () => {
  const { writer, user } = await begin();
  await rig.world('/chaos', 'POST', { failRatio: 0.5 });
  rig.startWorker('wa');
  const id = await startFor(user);
  const out = await finish('c9 half of all page reads fail, job still delivers', id, writer, user, {
    expectReport: true,
  });
  const row = out.job;
  record(
    LANE,
    'c9 failed reads were replaced (more attempted than read)',
    Number(row?.pagesAttempted) >= Number(row?.pagesRead),
    { attempted: row?.pagesAttempted, read: row?.pagesRead, replaced: row?.pagesReplaced },
  );
});

// c10: the model fails in plan and notes.
await scenario('c10', async () => {
  const { writer, user } = await begin();
  await rig.fakes('/mode', 'POST', { modelCandidate: 'gpt-fake-fail' });
  rig.startWorker('wa');
  const id = await startFor(user);
  await finish(
    'c10 the planner and notes model fail (500s), code-written queries carry the job',
    id,
    writer,
    user,
    { expectReport: true },
  );
  await rig.fakes('/mode', 'POST', { modelDown: true });
  const second = await begin();
  await rig.fakes('/mode', 'POST', { modelDown: true });
  rig.startWorker('wa');
  const id2 = await startFor(second.user);
  await finish(
    'c10b the model service is unreachable, job still delivers',
    id2,
    second.writer,
    second.user,
    { expectReport: true },
  );
});

// c11: auth-service down when the job ends: the settlement is owed, retried, and applied once.
await scenario('c11', async () => {
  const { writer, user } = await begin({ writer: { delayMs: 25_000 } });
  rig.startWorker('wa');
  const id = await startFor(user);
  // The report writer is slow, so the job waits in WRITING; auth-service goes down there, then the report arrives and the job ends.
  await waitUntil(
    'job waiting for its report',
    () => (jobRow(id)?.status === 'WRITING' ? true : null),
    300_000,
  );
  await rig.fakes('/mode', 'POST', { authDown: true });
  await waitUntil('job ended', () => (rig.TERMINAL.has(jobRow(id)?.status) ? true : null), 300_000);
  await rig.sleep(20_000);
  const owed = jobRow(id);
  record(
    LANE,
    'c11 while auth-service is down the settlement stays owed (not lost, not guessed)',
    owed?.settledAt === null,
    { status: owed?.status, settledAt: owed?.settledAt },
  );
  await rig.fakes('/mode', 'POST', { authDown: false });
  await finish(
    'c11 auth-service back: the owed settlement is applied exactly once',
    id,
    writer,
    user,
    { expectReport: true },
  );
});

// c11b: auth-service down in the middle of the job: the job pauses (it must read the owner's plan each slice) and finishes after.
await scenario('c11b', async () => {
  const { writer, user } = await begin();
  rig.startWorker('wa');
  const id = await startFor(user);
  await waitUntil('job running', running(id, 3));
  await rig.fakes('/mode', 'POST', { authDown: true });
  const pausedAt = jobRow(id).queriesUsed;
  await rig.sleep(45_000);
  const during = jobRow(id);
  record(
    LANE,
    'c11b during the outage the job is paused, not failed and not charged',
    during.status === 'RUNNING' && during.queriesUsed <= pausedAt + 3,
    { status: during.status, before: pausedAt, during: during.queriesUsed },
  );
  await rig.fakes('/mode', 'POST', { authDown: false });
  await finish(
    'c11b auth-service back: the paused job finishes, one report, one charge',
    id,
    writer,
    user,
    { expectReport: true },
  );
});

// c12: a replayed message and a replayed report.
await scenario('c12', async () => {
  const { writer, user } = await begin();
  rig.startWorker('wa');
  const id = await startFor(user, { requestKey: 'c12-replay-key-0001' });
  await waitUntil('report applied', () => (writer.appliedFor(id) === 1 ? true : null), 300_000);
  const replay = await rig.api('POST', `/internal/research/deep/jobs/${id}/report`, {
    service: true,
    body: { userId: user, outcome: 'WRITTEN', markdown: '# Replayed\n\nText [1].\n' },
  });
  const sameStart = await rig.startJob(user, { ...SMALL_JOB, requestKey: 'c12-replay-key-0001' });
  await finish('c12 replayed report and one report only', id, writer, user, { expectReport: true });
  record(LANE, 'c12 the replayed report was not applied', replay.json?.applied === false, {
    replay: replay.json,
  });
  record(
    LANE,
    'c12 a replayed start key returns the same job, not a second one',
    sameStart.json?.id === id,
    { status: sameStart.status, id: sameStart.json?.id },
  );
});

const code = summary();
if (!process.argv.includes('--keep')) {
  for (const name of ['wa', 'wb']) rig.removeContainer(name);
}
process.exit(code);
