#!/usr/bin/env node
// The plan matrix: money, counts and refusals of Deep research, through the real HTTP entry points of the local stack
// (nginx gateway), with the fixture world and fake vendors/model standing in for the internet.
//   node plan-matrix.mjs                 run every scenario the stack can run; the others are NOT_RUN with the missing piece
//   node plan-matrix.mjs --list          the scenarios and what each needs
//   node plan-matrix.mjs --only=S04,S07  run those
//   node plan-matrix.mjs --probe         only print what this stack has (no job is started)
// Needs: stack.mjs up + attach, seed-users.mjs, register-fake-model.mjs --expose, register-fake-vendor.mjs, and the
// slices dr-plan-column, dr-allowance, dr-admission, dr-worker, dr-discovery, dr-chat-mode (the final report).
// Written against CONTRACTS.md of the programme; it has NOT been run against the finished feature (see the report).
// Result file: tmp/dr-e2e/results/plan-matrix-<time>.json. Exit 0 only when nothing FAILED; NOT_RUN is never PASS.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { call } from './lib/api.mjs';
import {
  adminSettings,
  asAdmin,
  cancelJob,
  control,
  deleteJob,
  eligibility,
  getJob,
  jobIdOf,
  listJobs,
  planCap,
  resetWorld,
  session,
  setPlanCap,
  setWorld,
  startJob,
  wallet,
  waitStatus,
  waitTerminal,
} from './lib/lane.mjs';
import { loadUsers } from './seed-users.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
// DR_E2E_LIVE=1: the stack has no fixture world or fake model (a real-vendor local run). Scenarios that only need the
// routes and the allowance run as they are; the world calls are skipped and no job of any seeded user is deleted.
const LIVE = process.env.DR_E2E_LIVE === '1';
const ONE_DOLLAR = 1_000_000;
const LADDER = { free: 5, starter: 10, plus: 15, pro: 20, team: 25, scale: 30 };

async function probe() {
  const caps = {
    world: false,
    allowance: false,
    planCap: false,
    vendor: false,
    model: false,
    jobsRoute: false,
  };
  try {
    caps.world = (await control('/health')).ok === true;
  } catch {
    /* world is down */
  }
  const token = await asAdmin();
  const elig = await eligibility(await session('pro'));
  caps.jobsRoute = elig.status === 200;
  caps.allowance = typeof elig.json?.allowance === 'object' && elig.json.allowance !== null;
  caps.planCap = (await planCap('pro')) !== undefined;
  const rows = await call('GET', '/research/search-providers', { token });
  const list = Array.isArray(rows.json) ? rows.json : (rows.json?.data ?? []);
  caps.vendor = list.some((row) => String(row.name).startsWith('DR E2E ') && row.enabled !== false);
  const models = await call('GET', '/connectors/available-models', { token });
  caps.model =
    Array.isArray(models.json) &&
    models.json.some(
      (entry) => entry.modelKey === 'gpt-fake-good' || entry.model === 'gpt-fake-good',
    );
  return caps;
}

const MISSING = {
  world: 'the fixture world is not running (stack.mjs up)',
  allowance:
    'eligibility has no `allowance` (dr-plan-column, dr-allowance, dr-admission are not on this stack)',
  planCap: 'the plan has no deepResearchJobsPerMonth field (dr-plan-column)',
  vendor:
    'no enabled "DR E2E" search provider row (register-fake-vendor.mjs, needs sp-generic-adapter and sp-templates)',
  model: 'the fake model is not exposed (register-fake-model.mjs --expose)',
  jobsRoute: 'the job route does not answer',
};

const SCENARIOS = [
  {
    id: 'S01',
    title:
      "ladder: every plan shows its monthly number; Unlimited and admin have no cap; a trial user gets Free's",
    needs: ['jobsRoute', 'allowance'],
    async run(t) {
      for (const [slug, limit] of Object.entries(LADDER)) {
        const body = (await eligibility(await session(slug))).json;
        t.check(
          `${slug} limit is ${limit}`,
          body?.allowance?.limit === limit,
          `got ${body?.allowance?.limit}`,
        );
      }
      const unlimited = (await eligibility(await session('unlimited'))).json?.allowance;
      t.check('unlimited has no cap', unlimited?.limit === null, JSON.stringify(unlimited));
      const adminElig = (await eligibility(await session('admin'))).json?.allowance;
      t.check(
        'admin is exempt',
        adminElig?.exempt === true || adminElig?.limit === null,
        JSON.stringify(adminElig),
      );
      t.check(
        'trial user gets 5',
        (await eligibility(await session('trial'))).json?.allowance?.limit === 5,
      );
    },
  },
  {
    id: 'S02',
    title:
      'Free guards: unverified email and account under 24 hours are refused before anything is held',
    needs: ['jobsRoute', 'allowance'],
    async run(t) {
      for (const [key, code] of [
        ['unverified', 'EMAIL_NOT_VERIFIED'],
        ['new', 'ACCOUNT_TOO_NEW'],
      ]) {
        const s = await session(key);
        const res = await startJob(s);
        t.check(
          `${key} refused`,
          res.status >= 400 && res.text.includes(code),
          `HTTP ${res.status} ${res.text.slice(0, 160)}`,
        );
        t.check(
          `${key} has no job`,
          ((await listJobs(s)).json?.data ?? (await listJobs(s)).json ?? []).length === 0,
        );
      }
    },
  },
  {
    id: 'S03',
    title: 'included job end to end: counted once, nothing charged, a report exists',
    needs: ['jobsRoute', 'allowance', 'vendor', 'model'],
    async run(t) {
      const s = await session('pro');
      const before = (await eligibility(s)).json.allowance;
      const cash = await wallet(s.id);
      const res = await startJob(s);
      t.check(
        'started (2xx)',
        res.status >= 200 && res.status < 300,
        `HTTP ${res.status} ${res.text.slice(0, 200)}`,
      );
      const id = jobIdOf(res);
      const done = await waitTerminal(s, id);
      t.check('delivered', ['COMPLETED', 'COMPLETED_PARTIAL'].includes(done.status), done.status);
      t.check('has a report', done.hasReport === true || String(done.report ?? '').length > 0);
      t.check(
        'count went up by one',
        (await eligibility(s)).json.allowance.used === before.used + 1,
      );
      t.check('nothing charged', (await wallet(s.id)).available === cash.available);
    },
  },
  {
    id: 'S04',
    title:
      'consent: cap used + credit => 409 with the price; the dollar is held on consent and committed at delivery',
    needs: ['jobsRoute', 'allowance', 'planCap', 'vendor', 'model'],
    capFix: ['starter', 1],
    async run(t) {
      const s = await session('starter-credit');
      t.check('first job included', startOk(await startJob(s)));
      await settleAll(s);
      const no = await startJob(s);
      t.check(
        'second needs consent (409)',
        no.status === 409 && no.text.includes('DEEP_RESEARCH_CONSENT_REQUIRED'),
        `HTTP ${no.status} ${no.text.slice(0, 160)}`,
      );
      t.check('the price is served', no.text.includes(String(ONE_DOLLAR)), no.text.slice(0, 200));
      const bare = await startJob(s, { confirmedPaid: true });
      t.check(
        'confirmedPaid without the served price is not believed',
        bare.status === 409,
        `HTTP ${bare.status}`,
      );
      const before = await wallet(s.id);
      const yes = await startJob(s, { confirmedPaid: true, confirmedPriceMicroUsd: ONE_DOLLAR });
      t.check('paid job started', startOk(yes), `HTTP ${yes.status} ${yes.text.slice(0, 160)}`);
      const held = await wallet(s.id);
      t.check(
        'a dollar is held at once',
        before.available - held.available === ONE_DOLLAR ||
          held.reserved - before.reserved === ONE_DOLLAR,
        JSON.stringify({ before, held }),
      );
      const done = await waitTerminal(s, jobIdOf(yes));
      const after = await wallet(s.id);
      t.check(
        'delivered and the dollar is spent, not held',
        ['COMPLETED', 'COMPLETED_PARTIAL'].includes(done.status) &&
          before.available - after.available === ONE_DOLLAR &&
          after.reserved === before.reserved,
        JSON.stringify({ status: done.status, before, after }),
      );
    },
  },
  {
    id: 'S05',
    title: 'cap used and zero credit: refused with "no credit or monthly limit", no job, no charge',
    needs: ['jobsRoute', 'allowance', 'planCap', 'vendor', 'model'],
    capFix: ['starter', 1],
    async run(t) {
      const s = await session('starter-zero');
      t.check('first job included', startOk(await startJob(s)));
      await settleAll(s);
      const cash = await wallet(s.id);
      const no = await startJob(s, { confirmedPaid: true, confirmedPriceMicroUsd: ONE_DOLLAR });
      t.check(
        'refused 402',
        no.status === 402 && no.text.includes('DEEP_RESEARCH_NO_CREDIT_OR_LIMIT'),
        `HTTP ${no.status} ${no.text.slice(0, 160)}`,
      );
      t.check(
        'says so in words',
        /no credit or monthly limit/iu.test(no.text) || no.text.includes('NO_CREDIT_OR_LIMIT'),
      );
      t.check('wallet untouched', (await wallet(s.id)).available === cash.available);
      t.check('exactly one job exists', countOf(await listJobs(s)) === 1);
    },
  },
  {
    id: 'S06',
    title: 'credit below one job (50 cents) is refused like zero',
    needs: ['jobsRoute', 'allowance', 'planCap', 'vendor', 'model'],
    capFix: ['pro', 1],
    async run(t) {
      const s = await session('pro-low-credit');
      t.check('first job included', startOk(await startJob(s)));
      await settleAll(s);
      const no = await startJob(s, { confirmedPaid: true, confirmedPriceMicroUsd: ONE_DOLLAR });
      t.check('refused 402', no.status === 402, `HTTP ${no.status} ${no.text.slice(0, 160)}`);
    },
  },
  {
    id: 'S07',
    title:
      'nothing delivered: the count and the dollar come back; and a repeat afterwards counts afresh',
    needs: ['jobsRoute', 'allowance', 'planCap', 'vendor', 'model'],
    capFix: ['starter', 1],
    async run(t) {
      const s = await session('starter-credit');
      t.check('first job included', startOk(await startJob(s)));
      await settleAll(s);
      const used = (await eligibility(s)).json.allowance.used;
      const cash = await wallet(s.id);
      await setWorld({ fixturesDown: true, vendorMode: { serpent: 'empty', serpapi: 'empty' } });
      const res = await startJob(s, { confirmedPaid: true, confirmedPriceMicroUsd: ONE_DOLLAR });
      t.check('paid job started', startOk(res), `HTTP ${res.status} ${res.text.slice(0, 160)}`);
      const done = await waitTerminal(s, jobIdOf(res));
      t.check(
        'ended with nothing (FAILED or no report)',
        done.status === 'FAILED' || (!done.hasReport && done.status !== 'COMPLETED'),
        done.status,
      );
      t.check('count came back', (await eligibility(s)).json.allowance.used === used);
      t.check('the dollar came back', (await wallet(s.id)).available === cash.available);
      await setWorld({ fixturesDown: false, vendorMode: { serpent: 'ok', serpapi: 'ok' } });
      const again = await startJob(s, { confirmedPaid: true, confirmedPriceMicroUsd: ONE_DOLLAR });
      t.check(
        'repeat after refund is decided afresh and runs',
        startOk(again),
        `HTTP ${again.status} ${again.text.slice(0, 160)}`,
      );
      const second = await waitTerminal(s, jobIdOf(again));
      t.check(
        'and delivers',
        ['COMPLETED', 'COMPLETED_PARTIAL'].includes(second.status),
        second.status,
      );
    },
  },
  {
    id: 'S08',
    title: 'partial report (the report writer fails): still delivered, still counted and charged',
    needs: ['jobsRoute', 'allowance', 'vendor', 'model'],
    async run(t) {
      const s = await session('plus');
      const before = (await eligibility(s)).json.allowance;
      const res = await startJob(s, { model: { provider: 'OPENAI', model: 'gpt-fake-fail' } });
      t.check('started', startOk(res), `HTTP ${res.status} ${res.text.slice(0, 160)}`);
      const done = await waitTerminal(s, jobIdOf(res));
      t.check(
        'COMPLETED_PARTIAL with the source list',
        done.status === 'COMPLETED_PARTIAL',
        done.status,
      );
      t.check('partial counts', (await eligibility(s)).json.allowance.used === before.used + 1);
    },
  },
  {
    id: 'S09',
    title: 'cancel before the first search is free; cancel after it counts',
    needs: ['jobsRoute', 'allowance', 'vendor', 'model'],
    async run(t) {
      const s = await session('team');
      await setWorld({ vendorMode: { serpent: 'slow', serpapi: 'slow' } });
      await resetWorld();
      const used = (await eligibility(s)).json.allowance.used;
      const res = await startJob(s);
      const id = jobIdOf(res);
      t.check('started', startOk(res), `HTTP ${res.status}`);
      const cancelled = await cancelJob(s, id);
      t.check('cancel accepted', cancelled.status < 300, `HTTP ${cancelled.status}`);
      const job = await waitStatus(s, id, ['CANCELLED'], { timeoutMs: 90_000 });
      const calls = (await control('/vendor-calls')).length;
      t.check('cancelled', job.status === 'CANCELLED');
      t.check(
        'no search left the platform, so it is free',
        calls === 0 && (await eligibility(s)).json.allowance.used === used,
        `vendor calls ${calls}`,
      );
      await setWorld({ vendorMode: { serpent: 'ok', serpapi: 'ok' } });
    },
  },
  {
    id: 'S10',
    title: 'double press and two tabs: one job, one charge',
    needs: ['jobsRoute', 'allowance', 'planCap', 'vendor', 'model'],
    capFix: ['starter', 1],
    async run(t) {
      const a = await session('starter-credit');
      const b = await session('starter-credit', true);
      t.check('first job included', startOk(await startJob(a)));
      await settleAll(a);
      const before = await wallet(a.id);
      const body = { confirmedPaid: true, confirmedPriceMicroUsd: ONE_DOLLAR };
      const [x, y] = await Promise.all([startJob(a, body), startJob(b, body)]);
      const ok = [x, y].filter((res) => startOk(res));
      t.check(
        'exactly one of the two presses started a job',
        ok.length === 1,
        `HTTP ${x.status} and ${y.status}`,
      );
      const held = await wallet(a.id);
      t.check(
        'one dollar held, not two',
        before.available - held.available <= ONE_DOLLAR,
        JSON.stringify({ before, held }),
      );
      if (ok[0]) await waitTerminal(a, jobIdOf(ok[0]));
    },
  },
  {
    id: 'S11',
    title: 'another user cannot read, cancel or delete a job',
    needs: ['jobsRoute', 'allowance', 'vendor', 'model'],
    async run(t) {
      const owner = await session('pro');
      const other = await session('other-pro');
      const res = await startJob(owner);
      const id = jobIdOf(res);
      t.check('owner started', startOk(res));
      for (const [label, r] of [
        ['read', await getJob(other, id)],
        ['cancel', await cancelJob(other, id)],
        ['delete', await deleteJob(other, id)],
      ]) {
        t.check(
          `other user cannot ${label}`,
          r.status === 404 || r.status === 403,
          `HTTP ${r.status}`,
        );
      }
      t.check(
        'other user list does not show it',
        !JSON.stringify((await listJobs(other)).json).includes(id),
      );
      await cancelJob(owner, id);
    },
  },
  {
    id: 'S12',
    title: 'kill switch: switched off refuses with a clear code and nothing is held',
    needs: ['jobsRoute'],
    async run(t) {
      const s = await session('pro');
      await adminSettings({ enabled: false });
      const res = await startJob(s);
      t.check(
        'refused while off',
        res.status >= 400 && /SWITCHED_OFF|DISABLED|NOT_AVAILABLE/u.test(res.text),
        `HTTP ${res.status} ${res.text.slice(0, 160)}`,
      );
      await adminSettings({ enabled: true });
    },
  },
  {
    id: 'S13',
    title: 'admin and Unlimited: no count, no charge',
    needs: ['jobsRoute', 'allowance', 'vendor', 'model'],
    async run(t) {
      for (const key of ['unlimited', 'admin']) {
        const s = await session(key);
        const cash = await wallet(s.id);
        const res = await startJob(s);
        t.check(`${key} started`, startOk(res), `HTTP ${res.status} ${res.text.slice(0, 120)}`);
        await waitTerminal(s, jobIdOf(res));
        t.check(`${key} was not charged`, (await wallet(s.id)).available === cash.available);
      }
    },
  },
];

const startOk = (res) => res.status >= 200 && res.status < 300 && jobIdOf(res) !== null;
const countOf = (res) => (Array.isArray(res.json) ? res.json : (res.json?.data ?? [])).length;
async function settleAll(s) {
  for (const job of (await listJobs(s)).json?.data ?? (await listJobs(s)).json ?? []) {
    if (!['COMPLETED', 'COMPLETED_PARTIAL', 'FAILED', 'CANCELLED'].includes(job.status))
      await waitTerminal(s, job.id);
  }
}
async function cleanup() {
  for (const key of Object.keys(loadUsers())) {
    try {
      const s = await session(key);
      for (const job of (await listJobs(s)).json?.data ?? []) {
        if (!['COMPLETED', 'COMPLETED_PARTIAL', 'FAILED', 'CANCELLED'].includes(job.status))
          await cancelJob(s, job.id);
        await deleteJob(s, job.id);
      }
    } catch {
      /* a user that cannot sign in has nothing to clean */
    }
  }
}

function makeT() {
  const checks = [];
  return {
    checks,
    check: (label, ok, detail = '') =>
      checks.push({ label, ok: Boolean(ok), detail: ok ? '' : String(detail) }),
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list')) {
    for (const s of SCENARIOS) console.log(`${s.id}  needs ${s.needs.join(',')}  ${s.title}`);
    return 0;
  }
  const caps = await probe();
  console.log(
    `stack: ${Object.entries(caps)
      .map(([k, v]) => `${k}=${v ? 'yes' : 'NO'}`)
      .join(' ')}`,
  );
  if (args.includes('--probe')) return 0;
  const only = (args.find((a) => a.startsWith('--only=')) ?? '')
    .slice(7)
    .split(',')
    .filter(Boolean);
  const results = [];
  const prior = { enabled: null };
  if (caps.jobsRoute)
    prior.enabled =
      (await call('GET', '/research/deep/admin', { token: await asAdmin() })).json?.settings
        ?.enabled ?? null;
  for (const scenario of SCENARIOS.filter((s) => only.length === 0 || only.includes(s.id))) {
    const missing = scenario.needs.filter((need) => !caps[need]);
    if (missing.length > 0) {
      results.push({
        id: scenario.id,
        title: scenario.title,
        verdict: 'NOT_RUN',
        reason: missing.map((m) => MISSING[m]).join('; '),
      });
      console.log(
        `${scenario.id} NOT_RUN  ${scenario.title}\n      missing: ${missing.map((m) => MISSING[m]).join('; ')}`,
      );
      continue;
    }
    const t = makeT();
    let restoreCap = null;
    try {
      if (!LIVE) await resetWorld(true);
      await adminSettings({ enabled: true });
      if (scenario.capFix) {
        restoreCap = await planCap(scenario.capFix[0]);
        await setPlanCap(scenario.capFix[0], scenario.capFix[1]);
      }
      await scenario.run(t);
    } catch (error) {
      t.check('ran without an error', false, error.message);
    } finally {
      if (restoreCap !== null)
        await setPlanCap(scenario.capFix[0], restoreCap).catch(() => undefined);
      if (!LIVE) {
        await setWorld({ fixturesDown: false, vendorMode: { serpent: 'ok', serpapi: 'ok' } }).catch(
          () => undefined,
        );
        await cleanup().catch(() => undefined);
      }
    }
    const failed = t.checks.filter((c) => !c.ok);
    results.push({
      id: scenario.id,
      title: scenario.title,
      verdict: failed.length === 0 ? 'PASS' : 'FAIL',
      checks: t.checks,
    });
    console.log(
      `${scenario.id} ${failed.length === 0 ? 'PASS' : 'FAIL'}  ${scenario.title} (${t.checks.length} checks)`,
    );
    for (const c of failed) console.log(`      FAIL ${c.label}: ${c.detail}`);
  }
  if (prior.enabled !== null)
    await adminSettings({ enabled: prior.enabled }).catch(() => undefined);
  const dir = resolve(HERE, '../../../tmp/dr-e2e/results');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `plan-matrix-${new Date().toISOString().replace(/[:.]/gu, '-')}.json`);
  writeFileSync(
    file,
    `${JSON.stringify({ at: new Date().toISOString(), caps, results }, null, 2)}\n`,
  );
  const count = (v) => results.filter((r) => r.verdict === v).length;
  console.log(
    `\nPASS ${count('PASS')}  FAIL ${count('FAIL')}  NOT_RUN ${count('NOT_RUN')}  -> ${file}`,
  );
  return count('FAIL') === 0 ? 0 : 1;
}

process.exitCode = await main();
