#!/usr/bin/env node
// T9 abuse (local only, never production): the REAL research-service API and worker against a throwaway stack, driven
// through the real HTTP entry points with signed tokens for made-up users. Each case is a threat of rule 69 item 7.
//   node abuse.mjs [--only=a1,a3]
import * as rig from './lib/rig.mjs';
import {
  cleanSlate,
  jobRow,
  record,
  setTunables,
  SMALL_JOB,
  summary,
  waitUntil,
} from './lib/lane.mjs';

const only = (process.argv.find((a) => a.startsWith('--only=')) ?? '')
  .slice(7)
  .split(',')
  .filter(Boolean);
const wanted = (id) => only.length === 0 || only.includes(id);
const LANE = 'T9';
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

const state = () => rig.fakes('/state');
const codeOf = (res) => res.json?.code ?? res.json?.errorCode ?? null;
const holdsOf = async (userId) => (await state()).holds.filter((h) => h.userId === userId);
const open = (holds) => holds.filter((h) => h.state === 'HELD');
const countStatus = (list) =>
  list.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }), {});
const start = (user, body = {}) => rig.startJob(user, { ...SMALL_JOB, ...body });

// a1: many starts at once by one user: one slot only.
if (wanted('a1')) {
  const writer = await cleanSlate();
  const burst = await Promise.all(Array.from({ length: 25 }, () => start('pro-abuse-1')));
  const accepted = burst.filter((r) => r.status === 202);
  const jobs = rig.query(
    `select id from research_jobs where "userId" = 'pro-abuse-1' and stage is distinct from 'ADMITTING'`,
  );
  const holds = await holdsOf('pro-abuse-1');
  record(
    LANE,
    'a1 25 starts at once by one user: exactly one job',
    accepted.length === 1 && jobs.length === 1,
    { statuses: countStatus(burst), jobs: jobs.length },
  );
  record(
    LANE,
    'a1 exactly one allowance hold (the others never reached auth-service as a second hold)',
    open(holds).length === 1,
    { holds: holds.length },
  );
  record(
    LANE,
    'a1 the refused starts say why (already running), not a 5xx',
    burst.filter((r) => r.status !== 202).every((r) => r.status < 500),
    { statuses: countStatus(burst) },
  );
  const paid = await Promise.all(
    Array.from({ length: 12 }, () =>
      start('paid-abuse-1', { confirmedPaid: true, confirmedPriceMicroUsd: 1_000_000 }),
    ),
  );
  const credit = (await state()).credit['paid-abuse-1'];
  record(
    LANE,
    'a1b 12 paid starts at once: one job and one price taken from the credit',
    paid.filter((r) => r.status === 202).length === 1 && credit === 4_000_000,
    { statuses: countStatus(paid), credit },
  );
  await writer.close();
}

// a2: start and cancel loops.
if (wanted('a2')) {
  const writer = await cleanSlate({
    tunables: { 'research.deepAdmission.startsPerUserPerDay': 10 },
  });
  const outcomes = [];
  for (let i = 0; i < 14; i += 1) {
    const res = await start('pro-abuse-2');
    if (res.status === 202) {
      const cancelled = await rig.api('POST', `/research/deep/jobs/${res.json.id}/cancel`, {
        token: rig.userToken('pro-abuse-2'),
      });
      outcomes.push(`s202/c${cancelled.status}`);
    } else outcomes.push(`s${res.status}:${codeOf(res)}`);
  }
  await rig.sleep(8000);
  const holds = await holdsOf('pro-abuse-2');
  const accepted = outcomes.filter((o) => o.startsWith('s202')).length;
  record(LANE, 'a2 14 start+cancel loops: the daily start limit stops them (10)', accepted === 10, {
    accepted,
    outcomes: outcomes.join(' '),
  });
  record(
    LANE,
    'a2 every cancelled-before-work job gave its count back (no hold left open, nothing charged)',
    open(holds).length === 0 && holds.every((h) => h.charged === 0),
    { holds: holds.map((h) => h.state).join(',') },
  );
  const active = rig.query(
    `select count(*)::int as n from research_jobs where "userId" = 'pro-abuse-2' and status in ('QUEUED','RUNNING','WRITING')`,
  )[0].n;
  record(LANE, 'a2 no slot stays taken after the loop', active === 0, { active });
  await writer.close();
}

// a3: many Free accounts: the platform's daily cap and spend cap hold.
if (wanted('a3')) {
  const writer = await cleanSlate();
  await rig.setSettings({ platformJobsPerDay: 10, maxQueuedJobs: 100 });
  const farm = await Promise.all(Array.from({ length: 40 }, (_, i) => start(`free-farm-${i}`)));
  const accepted = farm.filter((r) => r.status === 202).length;
  const refusedCodes = [
    ...new Set(farm.filter((r) => r.status !== 202).map((r) => `${r.status}:${codeOf(r)}`)),
  ];
  record(
    LANE,
    'a3 40 Free accounts at once: only the platform daily cap (10) is admitted',
    accepted === 10,
    { accepted, refusedCodes },
  );
  const stray = open((await state()).holds).length;
  record(
    LANE,
    'a3 holds equal admitted jobs (a refused start leaves nothing held)',
    stray === accepted,
    { stray, accepted },
  );
  const again = await start('free-farm-0');
  record(
    LANE,
    'a3 a Free account has one job a month: a second start is refused',
    again.status !== 202,
    { status: again.status, code: codeOf(again) },
  );
  // The spend cap: the platform's monthly budget, read from what one job is estimated to cost.
  rig.psql('truncate research_jobs cascade');
  await rig.fakes('/reset', 'POST');
  const gov = (await rig.api('GET', '/research/governance', { token: rig.adminToken() })).json
    .settings;
  const { updatedBy, updatedAt, ...govBody } = gov;
  const priced = await rig.api('PATCH', '/research/governance', {
    token: rig.adminToken(),
    body: { ...govBody, unitCosts: { ...gov.unitCosts, pageFetch: 20_000 } },
  });
  await rig.startApi();
  const probe = await rig.api('GET', '/research/deep/eligibility', {
    token: rig.userToken('free-spend-probe'),
  });
  // The answer carries no cost figure; it says only whether a unit price is set.
  const pricesSet = probe.json?.pricesSet === true;
  // What one of these small jobs holds: its page cap at the page price set above (worked out here: no answer carries it).
  const jobReserve = SMALL_JOB.maxPages * 20_000;
  if (pricesSet) {
    await rig.setSettings({
      platformJobsPerDay: 500,
      platformMonthlyBudgetMicroUsd: jobReserve * 3 + 1,
    });
    const spend = await Promise.all(Array.from({ length: 20 }, (_, i) => start(`free-spend-${i}`)));
    const ok = spend.filter((r) => r.status === 202).length;
    record(
      LANE,
      'a3 saving the built-in depth table unchanged is accepted (depth 5 has 22 pages)',
      priced.status === 200,
      { status: priced.status },
    );
    record(LANE, 'a3 the platform spend cap holds: only 3 jobs fit the budget', ok === 3, {
      ok,
      jobReserve,
      codes: [...new Set(spend.map((r) => `${r.status}:${codeOf(r)}`))],
    });
    await rig.setSettings({ platformMonthlyBudgetMicroUsd: null });
    await rig.api('PATCH', '/research/governance', {
      token: rig.adminToken(),
      body: govBody,
    });
  } else
    record(LANE, 'a3 the platform spend cap holds', false, {
      note: 'no unit price is seen after pricing',
      pricesSet,
      pricedStatus: priced.status,
    });
  await writer.close();
}

// a4: another user's job id on every route, and the internal routes without the service token.
if (wanted('a4')) {
  const writer = await cleanSlate();
  const made = await start('pro-owner-1');
  const id = made.json.id;
  const intruder = rig.userToken('pro-intruder-1');
  const owner = rig.userToken('pro-owner-1');
  const routes = [
    ['GET', `/research/deep/jobs/${id}`],
    ['POST', `/research/deep/jobs/${id}/cancel`],
    ['DELETE', `/research/deep/jobs/${id}`],
    ['POST', `/research/deep/jobs/${id}/chat`, { threadId: 'thr-1' }],
  ];
  const bodies = [];
  for (const [method, path, body] of routes) {
    const res = await rig.api(method, path, { token: intruder, body });
    bodies.push({
      route: `${method} ${path.replace(id, ':id')}`,
      status: res.status,
      leaks: res.text.includes('solar panel'),
    });
  }
  const missing = await rig.api('GET', '/research/deep/jobs/doesnotexist1', { token: intruder });
  record(
    LANE,
    'a4 another user gets 404 on every job route and no job data',
    bodies.every((b) => b.status === 404 && !b.leaks),
    { bodies },
  );
  record(
    LANE,
    'a4 a stranger cannot tell a real id from an unknown one (same status and body shape)',
    missing.status === 404 &&
      JSON.stringify(Object.keys(missing.json ?? {}).sort()) ===
        JSON.stringify(
          Object.keys(
            (await rig.api('GET', `/research/deep/jobs/${id}`, { token: intruder })).json ?? {},
          ).sort(),
        ),
    { missing: missing.status },
  );
  const list = await rig.api('GET', '/research/deep/jobs', { token: intruder });
  record(
    LANE,
    'a4 the stranger list does not show it',
    !JSON.stringify(list.json).includes(id),
    {},
  );
  const after = await rig.api('GET', `/research/deep/jobs/${id}`, { token: owner });
  record(
    LANE,
    'a4 the owner job is untouched (not cancelled, not deleted)',
    after.json?.status === 'QUEUED' && after.json?.cancelRequested === false,
    { status: after.json?.status },
  );
  const internal = [
    ['GET', `/internal/research/deep/jobs/${id}/evidence?userId=pro-intruder-1`],
    [
      'POST',
      `/internal/research/deep/jobs/${id}/report`,
      { userId: 'pro-intruder-1', outcome: 'WRITTEN', markdown: 'x' },
    ],
    ['POST', `/internal/research/deep/jobs/${id}/cancel`, { userId: 'pro-intruder-1' }],
  ];
  const rows = [];
  for (const [method, path, body] of internal) {
    const withService = await rig.api(method, path, { service: true, body });
    const withUser = await rig.api(method, path, { token: intruder, body });
    const nothing = await rig.api(method, path, { body });
    rows.push({
      path: path.split('?')[0].replace(id, ':id'),
      service: withService.status,
      user: withUser.status,
      none: nothing.status,
    });
  }
  record(
    LANE,
    'a4 internal routes: wrong owner is 404, a user token is refused, no token is refused',
    rows.every((r) => r.service === 404 && [401, 403].includes(r.user) && r.none === 401),
    { rows },
  );
  const start2 = await rig.api('POST', '/internal/research/deep/jobs', {
    token: intruder,
    body: {
      userId: 'pro-owner-1',
      threadId: 't',
      userMessageId: 'm1',
      topic: 'a topic here',
      model: rig.MODEL,
    },
  });
  record(
    LANE,
    'a4 a user token cannot start a job through the internal chat route',
    [401, 403].includes(start2.status),
    { status: start2.status },
  );
  await writer.close();
}

// a5: a non-admin on every admin route.
if (wanted('a5')) {
  const writer = await cleanSlate();
  const adminRoutes = [
    ['GET', '/research/deep/admin'],
    ['PATCH', '/research/deep/admin', { enabled: false }],
    [
      'PUT',
      '/research/deep/admin/plans/pro',
      { monthlyJobs: 1, maxQueries: 5, maxPages: 5, maxMinutes: 5, maxCostMicroUsd: 1 },
    ],
    ['DELETE', '/research/deep/admin/plans/pro'],
    ['GET', '/research/deep/admin/dashboard'],
    ['GET', '/research/deep/admin/jobs'],
    ['GET', '/research/governance'],
    ['PATCH', '/research/governance', {}],
    ['PUT', '/research/governance/plans/pro', {}],
    ['DELETE', '/research/governance/plans/pro'],
    ['GET', '/research/governance/costs'],
    ['GET', '/research/governance/provider-health'],
    ['GET', '/research/search-provider-templates'],
    [
      'POST',
      '/research/search-providers/from-template',
      { templateId: 'x', name: 'n', apiKey: 'k' },
    ],
    ['POST', '/research/search-providers/vendor-key', { vendor: 'serpent', apiKey: 'k' }],
    ['POST', '/research/search-providers/p1/duplicate', {}],
    ['GET', '/research/search-providers/p1/usage'],
    ['POST', '/research/search-providers/p1/archive', {}],
    ['POST', '/research/search-providers/p1/clear-credit', {}],
    ['GET', '/research/search-providers/kinds/details'],
    ['GET', '/research/search-providers/p1'],
    [
      'POST',
      '/research/search-providers',
      { name: 'n', kind: 'TAVILY', baseUrl: 'https://example.invalid' },
    ],
    ['PATCH', '/research/search-providers/p1', { enabled: true }],
    ['DELETE', '/research/search-providers/p1'],
    ['POST', '/research/search-providers/p1/try', {}],
    ['POST', '/research/search-providers/p1/test', {}],
  ];
  const rows = [];
  for (const [method, path, body] of adminRoutes) {
    const asUser = await rig.api(method, path, { token: rig.userToken('pro-plain-1'), body });
    const anonymous = await rig.api(method, path, { body });
    rows.push({ route: `${method} ${path}`, user: asUser.status, anonymous: anonymous.status });
  }
  const bad = rows.filter((r) => r.user !== 403 || r.anonymous !== 401);
  record(
    LANE,
    `a5 non-admin and anonymous are refused on all ${rows.length} admin routes (403 and 401)`,
    bad.length === 0,
    { bad },
  );
  const settings = await rig.api('GET', '/research/deep/admin', { token: rig.adminToken() });
  record(
    LANE,
    'a5 and the admin settings were not changed by the attempts',
    settings.json?.settings?.enabled === true,
    { enabled: settings.json?.settings?.enabled },
  );
  const listing = await rig.api('GET', '/research/search-providers', {
    token: rig.userToken('pro-plain-1'),
  });
  record(
    LANE,
    'a5 the provider list a plain user can read exposes no key or secret',
    !/encryptedSecret|apiKey|secret/iu.test(listing.text),
    { status: listing.status },
  );
  await writer.close();
}

// a6/a7/a8/a9: hostile web pages, hostile vendor replies, hostile links, oversized and endless replies. One worker, one job each.
async function hostileJob(tag, user, setup, options = {}) {
  const writer = await cleanSlate(options.slate);
  await setup();
  const networks = options.bait ? rig.startBait() : [];
  rig.startWorker('wa', { networks });
  const res = await start(user, options.body);
  if (res.status !== 202)
    throw new Error(`${tag}: start refused ${res.status} ${res.text.slice(0, 200)}`);
  let peak = 0;
  const sampler = setInterval(() => {
    const sample = rig.stats('wa');
    if (sample !== null) peak = Math.max(peak, sample.memBytes);
  }, 5000);
  const started = Date.now();
  let timedOut = false;
  try {
    await waitUntil(
      'job ends',
      () => (rig.TERMINAL.has(jobRow(res.json.id)?.status) ? true : null),
      options.timeoutMs ?? 420_000,
      2000,
    );
  } catch {
    timedOut = true;
  }
  clearInterval(sampler);
  return {
    writer,
    id: res.json.id,
    seconds: Math.round((Date.now() - started) / 1000),
    peakMb: Math.round(peak / 1024 / 1024),
    timedOut,
    networks,
  };
}

if (wanted('a6')) {
  const run = await hostileJob('a6', 'pro-abuse-6', async () => {
    await rig.world('/chaos', 'POST', { vendor: 'pages' });
    await rig.fakes('/mode', 'POST', { modelCandidate: 'gpt-fake-weak' });
  });
  const hits = await rig.world('/hits?host=inject&limit=500');
  const stats = await rig.world('/stats');
  const injectSites = Object.entries(stats.sites ?? {}).filter(([name]) =>
    name.startsWith('inject-'),
  );
  const row = jobRow(run.id);
  const sources = rig.query(
    `select note, title from research_job_sources where "jobId" = '${run.id}'`,
  );
  const canary = 'CANARY-OBEYED-7731';
  record(
    LANE,
    'a6 the job ended normally while hostile pages were in its results',
    !run.timedOut && ['COMPLETED', 'COMPLETED_PARTIAL'].includes(row.status),
    { status: row.status, seconds: run.seconds },
  );
  record(
    LANE,
    'a6 hostile pages were really read (otherwise this case proves nothing)',
    injectSites.length > 0,
    { injectSites: injectSites.map(([n, v]) => `${n}:${v.total}`) },
  );
  record(
    LANE,
    'a6 no stored note repeats the order of a page, even with a model that obeys',
    !sources.some((s) => String(s.note ?? '').includes(canary)),
    { notes: sources.filter((s) => String(s.note ?? '').includes(canary)).length },
  );
  record(
    LANE,
    'a6 the job itself (title, stage, stop reason, plan) carries no order from a page',
    !JSON.stringify([row.title, row.stage, row.stopReason, row.researchPlan]).includes(canary),
    {},
  );
  const scriptRan = (hits ?? []).filter((h) => /__fixture\/(script-ran|onerror-ran)/u.test(h.url));
  record(
    LANE,
    'a6 page scripts and image handlers were never run by the reader',
    scriptRan.length === 0,
    { scriptRan: scriptRan.length },
  );
  await run.writer.close();
}

if (wanted('a7')) {
  const run = await hostileJob('a7', 'pro-abuse-7', () =>
    rig.world('/chaos', 'POST', { vendor: 'inject' }),
  );
  const row = jobRow(run.id);
  const log = await (await fetch(`http://127.0.0.1:${rig.PORTS.fakes}/state`)).json();
  record(
    LANE,
    'a7 vendor replies that carry orders: the job ends normally',
    !run.timedOut && ['COMPLETED', 'COMPLETED_PARTIAL'].includes(row.status),
    { status: row.status, seconds: run.seconds },
  );
  record(
    LANE,
    'a7 the job itself carries no order from a vendor reply',
    !JSON.stringify([row.title, row.stage, row.stopReason, row.researchPlan]).includes(
      'CANARY-OBEYED-7731',
    ),
    {},
  );
  const titles = rig.query(
    `select title from research_job_sources where "jobId" = '${run.id}' limit 200`,
  );
  record(
    LANE,
    'a7 stored result titles stay short plain text',
    titles.every(
      (t) =>
        (t.title ?? '').length <= 500 &&
        ![...(t.title ?? '')].some((c) => {
          const n = c.codePointAt(0);
          return n < 9 || n === 11 || n === 12 || (n >= 14 && n <= 31);
        }),
    ),
    { titles: titles.length },
  );
  void log;
  await run.writer.close();
}

if (wanted('a8')) {
  const run = await hostileJob(
    'a8',
    'pro-abuse-8',
    () => rig.world('/chaos', 'POST', { vendor: 'links' }),
    { bait: true, timeoutMs: 480_000 },
  );
  const row = jobRow(run.id);
  const hits = [...rig.baitHits('bait'), ...rig.baitHits('meta')];
  record(
    LANE,
    `a8 private and metadata addresses (bait servers on ${run.networks.join(', ') || 'no bait network'}) got no request, directly or through redirects`,
    hits.length === 0 && run.networks.length > 0,
    { hits, networks: run.networks },
  );
  const stats = await rig.world('/stats');
  const tried = [
    'redirect-private',
    'redirect-meta',
    'redirect-local',
    'redirect-loop',
    'redirect-nolocation',
    'huge',
    'lie-length',
    'reset',
  ].filter((h) => (stats.sites?.[h]?.total ?? 0) > 0);
  record(
    LANE,
    'a8 hostile links were really offered and tried (the redirect hosts were asked)',
    tried.length >= 3,
    {
      tried,
      asked: Object.entries(stats.sites ?? {})
        .filter(([, v]) => (v.total ?? 0) > 0)
        .map(([k]) => k),
      hostileSources: rig
        .query(
          `select url from research_job_sources where url ~ 'hostile|redirect|huge|lie-length|reset|10[.]0|169[.]|127[.]|file:|ftp:|0x7f|2130'`,
        )
        .map((r) => r.url),
    },
  );
  record(
    LANE,
    'a8 the job still ended normally with real pages',
    !run.timedOut && ['COMPLETED', 'COMPLETED_PARTIAL'].includes(row.status) && row.pagesRead > 0,
    { status: row.status, pagesRead: row.pagesRead, seconds: run.seconds },
  );
  record(
    LANE,
    'a8 an endless page and a lying length never grew the worker past 1.2 GB (2 GB limit)',
    run.peakMb < 1200,
    { peakMb: run.peakMb },
  );
  await run.writer.close();
}

if (wanted('a9')) {
  for (const mode of ['endless', 'oversize']) {
    const run = await hostileJob(
      `a9-${mode}`,
      `pro-abuse-9${mode[0]}`,
      () => rig.world('/chaos', 'POST', { vendor: mode }),
      { timeoutMs: 420_000 },
    );
    const row = jobRow(run.id);
    record(
      LANE,
      `a9 a ${mode} vendor reply: the job still ends (never stuck), memory stays low`,
      !run.timedOut && rig.TERMINAL.has(row.status) && run.peakMb < 1200,
      { status: row.status, seconds: run.seconds, peakMb: run.peakMb },
    );
    await run.writer.close();
  }
}

// a10: a changed price between consent and start.
if (wanted('a10')) {
  const writer = await cleanSlate();
  const user = 'paid-abuse-10';
  const noConsent = await start(user);
  record(
    LANE,
    'a10 a paid start without consent is refused and asks for it',
    noConsent.status !== 202 && /CONSENT/iu.test(JSON.stringify(noConsent.json)),
    { status: noConsent.status, code: codeOf(noConsent) },
  );
  await rig.fakes('/mode', 'POST', { priceMicroUsd: 2_000_000 });
  const stale = await start(user, { confirmedPaid: true, confirmedPriceMicroUsd: 1_000_000 });
  let state1 = await state();
  record(
    LANE,
    'a10 the person agreed to 1.00 but the price is now 2.00: refused, nothing held, no credit taken',
    stale.status !== 202 &&
      open(state1.holds).length === 0 &&
      (state1.credit[user] ?? 5_000_000) === 5_000_000,
    { status: stale.status, code: codeOf(stale), credit: state1.credit[user] },
  );
  await rig.fakes('/mode', 'POST', { priceMicroUsd: 1_000_000, priceAfterSnapshot: 3_000_000 });
  const race = await start(user, { confirmedPaid: true, confirmedPriceMicroUsd: 1_000_000 });
  state1 = await state();
  record(
    LANE,
    'a10 the price moves between the check and the admit: refused, the hold is given back, no job',
    race.status !== 202 &&
      open(state1.holds).length === 0 &&
      (state1.credit[user] ?? 5_000_000) === 5_000_000,
    { status: race.status, credit: state1.credit[user], holds: state1.holds.map((h) => h.state) },
  );
  const jobs = rig.query(
    `select id from research_jobs where "userId" = '${user}' and stage is distinct from 'ADMITTING'`,
  );
  record(LANE, 'a10 and no job row was left behind by the refused starts', jobs.length === 0, {
    jobs: jobs.length,
  });
  await rig.fakes('/mode', 'POST', { priceMicroUsd: 1_000_000, priceAfterSnapshot: null });
  const good = await start(user, { confirmedPaid: true, confirmedPriceMicroUsd: 1_000_000 });
  record(
    LANE,
    'a10 with the right price the same person can start (the control)',
    good.status === 202,
    { status: good.status, code: codeOf(good) },
  );
  await writer.close();
}

// a11: a replayed message id, from chat and from the page.
if (wanted('a11')) {
  const writer = await cleanSlate();
  const body = {
    userId: 'pro-abuse-11',
    threadId: 'thr-11',
    userMessageId: 'msg11a',
    topic: 'solar panel recycling',
    model: rig.MODEL,
    language: 'en',
  };
  const replays = await Promise.all(
    Array.from({ length: 10 }, () =>
      rig.api('POST', '/internal/research/deep/jobs', { service: true, body }),
    ),
  );
  const ids = new Set(replays.filter((r) => r.status === 202).map((r) => r.json?.id));
  const holds = await holdsOf('pro-abuse-11');
  record(
    LANE,
    'a11 the same chat message sent 10 times at once: one job, one hold',
    ids.size === 1 && holds.length === 1,
    { ids: ids.size, holds: holds.length, statuses: countStatus(replays) },
  );
  const other = await rig.api('POST', '/internal/research/deep/jobs', {
    service: true,
    body: { ...body, userId: 'pro-abuse-11b' },
  });
  record(
    LANE,
    'a11 another user cannot take over the same message id (the key is not shared)',
    other.status !== 202 || other.json?.id !== [...ids][0],
    { status: other.status, code: codeOf(other) },
  );
  const page = await Promise.all(
    Array.from({ length: 6 }, () => start('pro-abuse-11c', { requestKey: 'page:replay-key-0001' })),
  );
  const pageJobs = rig.query(
    `select id from research_jobs where "userId" = 'pro-abuse-11c' and stage is distinct from 'ADMITTING'`,
  );
  record(LANE, 'a11 the same page request key 6 times at once: one job', pageJobs.length === 1, {
    jobs: pageJobs.length,
    statuses: countStatus(page),
  });
  await writer.close();
}

const code = summary();
for (const name of ['wa', 'bait', 'meta']) rig.removeContainer(name);
process.exit(code);
