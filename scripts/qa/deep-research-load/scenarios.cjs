// Runs inside the throwaway research-api container: real start/cancel routes, real auth-service, real workers.
// usage (run.sh does it): node scenarios.cjs <scenario> ; scenarios print PASS/FAIL lines read from both databases.
const { Client } = require('/app/node_modules/pg');
const fs = require('node:fs');
const { createHmac } = require('node:crypto');
const TOKEN = process.env.INTER_SERVICE_AUTH_TOKEN;
const EXPECTED = '/tmp/deleted-expected.json';
const research = new Client({ connectionString: process.env.RESEARCH_DATABASE_URL });
const auth = new Client({
  connectionString: process.env.RESEARCH_DATABASE_URL.replace(/\/research$/, '/auth'),
});
const rq = async (s, a) => (await research.query(s, a)).rows;
const aq = async (s, a) => (await auth.query(s, a)).rows;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const many = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
};
async function post(path, body) {
  try {
    const res = await fetch(`http://127.0.0.1:4016/api/v1/internal/research/deep/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Service ${TOKEN}` },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { http: res.status, ...json };
  } catch (error) {
    return { http: 0, code: String(error.cause?.code ?? error.message) };
  }
}
// A 503 is the service saying "not now, nothing was charged": press again, as a person would, and count it.
let busyAnswers = 0;
async function start(userId, mid, extra = {}) {
  const body = {
    userId,
    threadId: `t-${mid}`,
    userMessageId: mid,
    topic: `solar storage costs and policy ${mid}`,
    ...extra,
  };
  let answer = await post('jobs', body);
  for (let tries = 0; tries < 30 && answer.http === 503; tries += 1) {
    busyAnswers += 1;
    await sleep(500 + Math.random() * 2000);
    answer = await post('jobs', body);
  }
  return answer;
}
const cancel = (userId, id) => post(`jobs/${id}/cancel`, { userId });
/** A made-up user's own access token, so a delete goes through the real user route. */
function userToken(sub) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub, email: `${sub}@drload.invalid`, role: 'USER', tokenKind: 'user', sessionId: `s-${sub}`, aud: 'claw-user-api', iss: 'claw-auth-service', iat: now, exp: now + 3600 })}`;
  return `${body}.${createHmac('sha256', process.env.JWT_SECRET).update(body).digest('base64url')}`;
}
const remove = async (userId, id) =>
  (
    await fetch(`http://127.0.0.1:4016/api/v1/research/deep/jobs/${id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${userToken(userId)}` },
    })
  ).status;
const percentile = (values, p) =>
  [...values].sort((a, b) => a - b)[
    Math.min(values.length - 1, Math.floor((p / 100) * values.length))
  ];
const tally = (rs) => {
  const out = {};
  for (const r of rs) {
    const k = r.http === 202 ? '202' : `${r.http}:${r.code}`;
    out[k] = (out[k] ?? 0) + 1;
  }
  return JSON.stringify(out);
};
const setting = (key, value) =>
  rq(
    `insert into tunable_settings (id,key,value,version) values (md5($1),$1,$2,1) on conflict (key) do update set value=excluded.value`,
    [key, String(value)],
  );

let peakRunning = 0;
let peakUserActive = 0;
let watching = true;
async function watch() {
  while (watching) {
    const [a] = await rq(
      `select count(*)::int n from research_jobs where status='RUNNING' and not "cancelRequested" and "leaseUntil" > now() at time zone 'utc'`,
    );
    const [b] = await rq(
      `select coalesce(max(n),0)::int m from (select count(*)::int n from research_jobs where status in ('QUEUED','RUNNING','WRITING') group by "userId") x`,
    );
    peakRunning = Math.max(peakRunning, a.n);
    peakUserActive = Math.max(peakUserActive, b.m);
    await sleep(150);
  }
}
const counts = async () =>
  Object.fromEntries(
    (await rq('select status::text s, count(*)::int n from research_jobs group by 1')).map((r) => [
      r.s,
      r.n,
    ]),
  );

/** Waits until no job is queued or running and every ended job is settled. */
async function drain(label, timeoutS = 1800) {
  const t = Date.now();
  let last;
  while ((Date.now() - t) / 1000 < timeoutS) {
    const [x] = await rq(`select count(*) filter (where status in ('QUEUED','RUNNING'))::int live,
      count(*) filter (where status='WRITING')::int writing,
      count(*) filter (where status not in ('QUEUED','RUNNING','WRITING') and "settledAt" is null)::int owed from research_jobs`);
    last = x;
    if (x.live === 0 && x.owed === 0) break;
    await sleep(2000);
  }
  console.log(
    `     [${label}] drained in ${Math.round((Date.now() - t) / 1000)}s ${JSON.stringify(last)} ${JSON.stringify(await counts())}`,
  );
  return last;
}

/** Both databases must tell one story: every hold belongs to a job, every ended job was paid back or kept. */
async function invariants(label) {
  const jobs = await rq(
    'select "userId" u, "requestKey" k, status::text s, stage, "settledAt" t, "stopReason" why, "queriesUsed" q, "searchCalls" sc, "sourcesFound" sf, "reportMarkdown" md from research_jobs',
  );
  const adm = await aq(
    "select user_id u, request_id k, state::text s, billing::text b from deep_research_admissions where user_id like 'r%'",
  );
  const byKey = new Map(jobs.map((j) => [`${j.u}|${j.k}`, j]));
  const holdsWithoutJob = adm.filter(
    (a) => ['ACTIVE', 'PENDING'].includes(a.s) && !byKey.has(`${a.u}|${a.k}`),
  );
  check(
    `${label} no hold without a job`,
    holdsWithoutJob.length === 0,
    `${holdsWithoutJob.length} ${JSON.stringify(holdsWithoutJob.slice(0, 3))}`,
  );
  const wrong = [];
  for (const j of jobs) {
    const a = adm.find((x) => x.u === j.u && x.k === j.k);
    const ended = !['QUEUED', 'RUNNING', 'WRITING'].includes(j.s);
    if (a === undefined) wrong.push({ k: j.k, why: 'job without admission', s: j.s });
    else if (ended && a.s === 'ACTIVE')
      wrong.push({ k: j.k, why: 'ended but still held', s: j.s, stop: j.why });
    else if (!ended && a.s !== 'ACTIVE')
      wrong.push({ k: j.k, why: 'live job, hold gone', s: j.s, a: a.s });
    else if (a.s === 'CONSUMED' && j.s === 'CANCELLED' && !(j.q > 0 && (j.sc > 0 || j.sf > 0)))
      wrong.push({ k: j.k, why: 'charged though nothing was searched' });
    else if (a.s === 'CONSUMED' && j.s === 'FAILED')
      wrong.push({ k: j.k, why: 'charged for a failed job' });
  }
  check(
    `${label} every job and its hold agree`,
    wrong.length === 0,
    `${wrong.length} of ${jobs.length} ${JSON.stringify(wrong.slice(0, 4))}`,
  );
  const slot =
    await aq(`select f.user_id from feature_usage_records f left join deep_research_admissions a on a.feature_usage_id=f.id
    where f.user_id like 'r%' and ((f.state='RESERVED' and (a.id is null or a.state<>'ACTIVE')) or (f.state='CONSUMED' and (a.id is null or a.state<>'CONSUMED')))`);
  check(`${label} no orphan monthly slot`, slot.length === 0, String(slot.length));
  const money = await aq(`select w.user_id, w.reserved_micro_usd::bigint r,
    coalesce((select sum(grant_delta_micro_usd+purchased_delta_micro_usd) from credit_ledger_entries l where l.user_id=w.user_id and l.kind::text not in ('PLAN_GRANT','GRANT_EXPIRY')),0)::bigint net,
    coalesce((select sum(charged_micro_usd-coalesce(refunded_micro_usd,0)) from deep_research_admissions a where a.user_id=w.user_id and a.state in ('ACTIVE','CONSUMED')),0)::bigint kept
    from user_credit_wallets w where w.user_id like 'r%'`);
  const bad = money.filter((m) => -Number(m.net) !== Number(m.kept) || Number(m.r) !== 0);
  check(
    `${label} money out equals what live and delivered jobs keep`,
    bad.length === 0,
    `${bad.length} ${JSON.stringify(bad.slice(0, 3))}`,
  );
  const [pend] = await rq(
    `select count(*)::int n from research_jobs where stage in ('ADMITTING','RELEASING')`,
  );
  check(`${label} no start left pending`, pend.n === 0, String(pend.n));
  const [cost] = await rq(
    `select count(*)::int n from research_jobs j join research_cost_entries c on c."runId"=j."runId" where j.status not in ('QUEUED','RUNNING','WRITING') and c."heldMicroUsd" <> 0`,
  );
  check(`${label} no research money still held on ended jobs`, cost.n === 0, String(cost.n));
  const [dup] = await rq(
    'select count(*)::int n from (select "jobId","canonicalKey" from research_job_sources group by 1,2 having count(*)>1) d',
  );
  check(`${label} no duplicate sources`, dup.n === 0, String(dup.n));
}

async function reset() {
  await rq(
    'truncate research_jobs, research_job_sources, research_runs, research_cost_entries, research_sources cascade',
  );
  await aq("delete from credit_ledger_entries where user_id like 'r%-%'");
  await aq("delete from feature_usage_records where user_id like 'r%-%'");
  await aq("delete from users where id ~ '^r[a-z]*-'");
  await aq("delete from user_credit_wallets where user_id ~ '^r[a-z]*-'");
}
const users = (p, slug, n, credit) => aq('select st_users($1,$2,$3,$4)', [p, slug, n, credit]);

const scenarios = {
  // 100 different users at once on a queue of 30 and 3 slots: each is accepted and ends, or is refused with nothing charged.
  async burst() {
    await users('rb', 'starter', 100, 2000000);
    await sleep(31000);
    const times = [];
    const t = Date.now();
    const rs = await many(100, async (u) => {
      const r = await start(`rb-${u}`, `bu-${u}`);
      times.push(Date.now() - t);
      return r;
    });
    console.log(
      `     100 starts p50=${percentile(times, 50)}ms p95=${percentile(times, 95)}ms p99=${percentile(times, 99)}ms ${tally(rs)}`,
    );
    check(
      'burst: every start answered, none with 500',
      rs.every((r) => r.http > 0 && r.http !== 500),
      tally(rs.filter((r) => r.http === 0 || r.http === 500)),
    );
    const accepted = new Set(rs.map((r, u) => (r.http === 202 ? `rb-${u}` : null)).filter(Boolean));
    const held = await aq(
      "select user_id u from deep_research_admissions where user_id like 'rb-%' and state::text in ('ACTIVE','CONSUMED','PENDING')",
    );
    check(
      'burst: a refused user keeps no hold',
      held.every((h) => accepted.has(h.u)),
      `accepted=${accepted.size} holds=${held.length}`,
    );
    await drain('burst');
    const lost =
      accepted.size -
      (await rq('select count(*)::int n from research_jobs where "settledAt" is not null'))[0].n;
    check(
      'burst: no accepted job lost or unsettled',
      lost === 0,
      `accepted=${accepted.size} lost=${lost}`,
    );
    await invariants('burst');
  },
  // Money end to end: bought budgets (double pressed), some cancelled at once, some mid-run, the rest delivered.
  async paid() {
    await rq('update research_job_configs set "maxQueuedJobs"=100');
    await users('rp', 'starter', 20, 5000000);
    await sleep(31000);
    const buy = { confirmedPaid: true, budgetMicroUsd: 2000000, confirmedPriceMicroUsd: 2000000 };
    const rs = [];
    for (let i = 0; i < 20; i += 4)
      rs.push(...(await many(4, (k) => many(3, () => start(`rp-${i + k}`, `pd-${i + k}`, buy)))));
    console.log(`     buys ${tally(rs.flat())}`);
    const jobs = rs
      .map((r, u) => ({ u: `rp-${u}`, id: r.find((x) => x.id)?.id }))
      .filter((j) => j.id);
    await many(5, (i) =>
      many(5, () => cancel(jobs[jobs.length - 1 - i].u, jobs[jobs.length - 1 - i].id)),
    );
    await sleep(6000);
    const running = await rq(
      `select id,"userId" u from research_jobs where status='RUNNING' limit 3`,
    );
    await many(running.length, (i) => many(5, () => cancel(running[i].u, running[i].id)));
    await drain('paid');
    await invariants('paid');
    const by = await aq(
      `select a.state::text s, a.billing::text b, a.budget_micro_usd::bigint bu, a.charged_micro_usd::bigint c, a.refunded_micro_usd::bigint f from deep_research_admissions a where user_id like 'rp-%'`,
    );
    const sum = {};
    for (const r of by) {
      const k = `${r.s}/${r.b} charged=${r.c} refunded=${r.f}`;
      sum[k] = (sum[k] ?? 0) + 1;
    }
    console.log(`     ${JSON.stringify(sum)}`);
  },
  // 40 users press 5 starts each at once; platform: 1 active per user, 30 queue places (3 kept for paid), 3 running.
  async flood() {
    await users('rf', 'starter', 40, 0);
    const t = Date.now();
    const rs = await many(40, (u) => many(5, (j) => start(`rf-${u}`, `fl-${u}-${j}`)));
    const flat = rs.flat();
    console.log(`     200 starts answered in ${Date.now() - t}ms ${tally(flat)}`);
    const [n] = await rq('select count(*)::int n from research_jobs');
    check('flood: a user never has two active jobs', peakUserActive <= 1, `peak=${peakUserActive}`);
    check('flood: queue bound holds', n.n <= 33, `jobs=${n.n} (30 queued + 3 running)`);
    check(
      'flood: no 5xx',
      flat.every((r) => r.http > 0 && r.http < 500),
      tally(flat.filter((r) => r.http >= 500 || r.http === 0)),
    );
    await drain('flood');
    await invariants('flood');
  },
  // The same chat message submitted 30x at once, then again after the job ended.
  async double() {
    await users('rd', 'starter', 10, 3000000);
    const rs = await many(10, (u) => many(30, () => start(`rd-${u}`, `dd-${u}`)));
    const flat = rs.flat();
    const [n] = await rq('select count(*)::int n from research_jobs');
    const [a] = await aq(
      "select count(*)::int n from deep_research_admissions where user_id like 'rd-%'",
    );
    const ids = new Set(flat.filter((r) => r.http === 202).map((r) => r.id));
    check(
      'double: 30 presses => one job and one admission per user',
      n.n === 10 && a.n === 10 && ids.size === 10,
      `jobs=${n.n} adm=${a.n} ids=${ids.size} ${tally(flat)}`,
    );
    check(
      'double: every press got the job',
      flat.every((r) => r.http === 202),
      tally(flat),
    );
    await drain('double');
    const again = await many(10, (u) => start(`rd-${u}`, `dd-${u}`));
    const [n2] = await rq('select count(*)::int n from research_jobs');
    check(
      'double: a press after the end returns the same job',
      n2.n === 10 && again.every((r) => ids.has(r.id)),
      tally(again),
    );
    await invariants('double');
  },
  // Many jobs per user at once: 5 active allowed, 8 starts a day, then past the monthly count with consent.
  async perUser() {
    await rq('update research_job_configs set "maxActiveJobsPerUser"=5, "maxQueuedJobs"=100');
    await setting('research.deepAdmission.startsPerUserPerDay', 8);
    await users('rm', 'starter', 8, 0);
    await sleep(31000);
    const rs = await many(8, (u) => many(20, (j) => start(`rm-${u}`, `pu-${u}-${j}`)));
    const flat = rs.flat();
    const per = await rq('select "userId", count(*)::int n from research_jobs group by 1');
    check(
      'perUser: at most 5 active per user',
      peakUserActive <= 5 && per.every((p) => p.n <= 5),
      `peak=${peakUserActive} ${tally(flat)}`,
    );
    check(
      'perUser: no 5xx',
      flat.every((r) => r.http > 0 && r.http < 500),
      tally(flat.filter((r) => r.http >= 500 || r.http === 0)),
    );
    await drain('perUser');
    const second = await many(8, (u) => many(20, (j) => start(`rm-${u}`, `pu2-${u}-${j}`)));
    const per2 = await rq('select "userId", count(*)::int n from research_jobs group by 1');
    check(
      'perUser: daily start limit 8 holds under a second burst',
      per2.every((p) => p.n <= 8),
      `${JSON.stringify(per2.map((p) => p.n))} ${tally(second.flat())}`,
    );
    await drain('perUser-2');
    await invariants('perUser');
    await setting('research.deepAdmission.startsPerUserPerDay', 100);
    await rq('update research_job_configs set "maxActiveJobsPerUser"=1, "maxQueuedJobs"=30');
  },
  // Cancels while queued, while running and repeated five times at once, some racing the start itself.
  async cancels() {
    await rq('update research_job_configs set "maxActiveJobsPerUser"=2, "maxQueuedJobs"=100');
    await users('rc', 'starter', 30, 0);
    await sleep(31000);
    const rs = await many(30, (u) => start(`rc-${u}`, `cx-${u}-0`, {}));
    const jobs = rs.map((r, u) => ({ u: `rc-${u}`, id: r.id })).filter((j) => j.id);
    const early = await many(8, (i) => many(5, () => cancel(jobs[i].u, jobs[i].id)));
    check(
      'cancels: cancel of queued jobs answers 200 every time',
      early.flat().every((r) => r.http === 200),
      tally(early.flat()),
    );
    const t = Date.now();
    let waves = 0;
    const answers = [];
    while (Date.now() - t < 60000 && waves < 6) {
      const running = await rq(
        `select id, "userId" u from research_jobs where status='RUNNING' order by random() limit 2`,
      );
      answers.push(
        ...(
          await many(running.length, (i) => many(5, () => cancel(running[i].u, running[i].id)))
        ).flat(),
      );
      if (running.length > 0) waves += 1;
      await sleep(1500);
    }
    check(
      'cancels: cancel of running jobs answers 200',
      answers.every((r) => r.http === 200),
      `waves=${waves} ${tally(answers)}`,
    );
    const other = await cancel('rc-1', jobs[20]?.id);
    check('cancels: another user cannot cancel', other.http === 404, String(other.http));
    // cancel racing its own start: cancel by id is unknown until the job shows, so cancel the moment it appears
    const second = await many(30, async (u) => {
      const r = await start(`rc-${u}`, `cx-${u}-1`);
      return r.id ? many(3, () => cancel(`rc-${u}`, r.id)) : [r];
    });
    console.log(`     start-then-cancel ${tally(second.flat())}`);
    await drain('cancels');
    await invariants('cancels');
    await rq('update research_job_configs set "maxActiveJobsPerUser"=1, "maxQueuedJobs"=30');
  },
};

(async () => {
  await research.connect();
  await auth.connect();
  const name = process.argv[2];
  if (name === 'deleted-start') {
    // Jobs are admitted and searching; the host then stops auth-service, so nothing can be settled.
    await reset();
    await rq('update research_job_configs set "maxQueuedJobs"=100');
    await users('rx', 'starter', 6, 0);
    // The retry loop must not settle between auth coming back and the delete: push its next round far away.
    await setting('research.deepAdmission.settlementRetrySeconds', 900);
    await sleep(31000);
    const rs = await many(6, (u) => start(`rx-${u}`, `del-${u}`));
    check(
      'deleted: all six started',
      rs.every((r) => r.http === 202),
      tally(rs),
    );
    for (let i = 0; i < 300; i += 1) {
      const [x] = await rq(
        'select count(*)::int n from research_jobs where "searchCalls" > 0 or "sourcesFound" > 0',
      );
      if (x.n >= 3) break;
      await sleep(500);
    }
  } else if (name === 'deleted-cancel') {
    const jobs = await rq('select id, "userId" u from research_jobs');
    await many(jobs.length, (i) => cancel(jobs[i].u, jobs[i].id));
    for (let i = 0; i < 180; i += 1) {
      const [x] = await rq(
        `select count(*)::int n from research_jobs where status in ('QUEUED','RUNNING','WRITING')`,
      );
      if (x.n === 0) break;
      await sleep(1000);
    }
  } else if (name === 'deleted-remove') {
    // One finished job gets a made-up report, so a delivered report is in the set too.
    await rq(`update research_jobs set status='COMPLETED', "reportMarkdown"='made-up report', "searchesAnswered"=greatest("searchesAnswered",1)
      where id = (select id from research_jobs where "searchesAnswered" > 0 order by id limit 1)`);
    const before = await rq(
      'select "userId" u, "requestKey" k, id, status::text s, "queriesUsed" q, "searchCalls" sc, "sourcesFound" sf, "reportMarkdown" md, "settledAt" t from research_jobs',
    );
    check(
      'deleted: nothing was settled while auth was down',
      before.every((j) => j.t === null),
      String(before.filter((j) => j.t !== null).length),
    );
    const answers = await many(before.length, (i) => remove(before[i].u, before[i].id));
    check(
      'deleted: the user route deleted every finished job',
      answers.every((a) => a === 204),
      JSON.stringify(answers),
    );
    const charged = (j) =>
      j.s === 'CANCELLED' ? j.q > 0 && (j.sc > 0 || j.sf > 0) : j.s !== 'FAILED' && Boolean(j.md);
    const expected = before.map((j) => ({
      u: j.u,
      k: j.k,
      state: charged(j) ? 'CONSUMED' : 'RELEASED',
    }));
    check(
      'deleted: at least one job owes a charge',
      expected.some((e) => e.state === 'CONSUMED'),
      JSON.stringify(expected.map((e) => e.state)),
    );
    fs.writeFileSync(EXPECTED, JSON.stringify(expected));
    await setting('research.deepAdmission.settlementRetrySeconds', 10);
  } else if (name === 'deleted-verify') {
    const expected = JSON.parse(fs.readFileSync(EXPECTED, 'utf8'));
    await drain('deleted', 300);
    const adm = await aq(
      "select user_id u, request_id k, state::text s from deep_research_admissions where user_id like 'rx-%'",
    );
    const wrong = expected.filter(
      (e) => adm.find((a) => a.u === e.u && a.k === e.k)?.s !== e.state,
    );
    check(
      'deleted: a delete before the settlement changed no charge into a refund',
      wrong.length === 0,
      `${wrong.length} of ${expected.length} ${JSON.stringify(wrong)}`,
    );
    const [left] = await rq(
      `select count(*)::int n from research_jobs where topic <> '' or "planState"::text like '%solar%'`,
    );
    check('deleted: no text of a deleted job is left', left.n === 0, String(left.n));
  } else if (name === 'load') {
    // fixtures and starts only; the host script kills containers meanwhile, then calls `verify`
    await rq('update research_job_configs set "maxQueuedJobs"=100');
    await users('rk', 'starter', 24, 0);
    await sleep(31000);
    const size = Number(process.argv[3] ?? 24);
    const t = Date.now();
    const rs = [];
    for (let i = 0; i < 24; i += size)
      rs.push(...(await many(Math.min(size, 24 - i), (k) => start(`rk-${i + k}`, `kl-${i + k}`))));
    console.log(`     load size=${size} in ${Date.now() - t}ms ${tally(rs)}`);
  } else if (name === 'verify') {
    await drain(process.argv[3] ?? 'verify', 1800);
    await invariants(process.argv[3] ?? 'verify');
  } else if (name === 'reset') {
    await reset();
  } else {
    await reset();
    peakRunning = 0;
    peakUserActive = 0;
    const w = watch();
    await scenarios[name]();
    watching = false;
    await w;
    check(
      `${name}: platform never ran above 3 jobs at once`,
      peakRunning <= 3,
      `peak=${peakRunning}`,
    );
  }
  if (busyAnswers > 0)
    console.log(`     busy (503) answers that were pressed again: ${busyAnswers}`);
  console.log(`failed checks: ${failed}`);
  await research.end();
  await auth.end();
})().catch((e) => {
  console.log('CRASH', e.stack);
  process.exit(1);
});
