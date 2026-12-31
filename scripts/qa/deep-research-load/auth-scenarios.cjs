// Runs inside the throwaway auth container: hammers the real admit/settle routes, then checks the real tables.
const { Client } = require('/app/node_modules/pg');
const TOKEN = process.env.INTER_SERVICE_AUTH_TOKEN;
const db = new Client({ connectionString: process.env.AUTH_DATABASE_URL });
const q = async (sql, args) => (await db.query(sql, args)).rows;
const lat = [];
async function call(path, body) {
  const t = Date.now();
  const res = await fetch(`http://127.0.0.1:4001/api/v1/internal/deep-research/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Service ${TOKEN}` },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  lat.push(Date.now() - t);
  return { status: res.status, ...json };
}
const admit = (userId, requestId, extra = {}) =>
  call('admit', { userId, requestId, confirmedPaid: false, ...extra });
const settle = (userId, requestId, settlement, extra = {}) =>
  call('settle', { userId, requestId, settlement, ...extra });
const tally = (rs) => {
  const out = {};
  for (const r of rs) {
    const k =
      r.status === 200
        ? r.outcome
          ? `${r.outcome}${r.reason ? `:${r.reason}` : ''}`
          : `${r.state}/applied=${r.applied}`
        : `${r.status}:${r.code ?? r.message}`;
    out[k] = (out[k] ?? 0) + 1;
  }
  return JSON.stringify(out);
};
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
};
const many = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));

async function money(userId) {
  const [w] = await q(
    'select grant_micro_usd::bigint g, purchased_micro_usd p, reserved_micro_usd r from user_credit_wallets where user_id=$1',
    [userId],
  );
  const [l] = await q(
    "select coalesce(sum(grant_delta_micro_usd+purchased_delta_micro_usd) filter (where kind::text not in ('PLAN_GRANT','GRANT_EXPIRY')),0) s, coalesce(sum(grant_delta_micro_usd+purchased_delta_micro_usd) filter (where kind::text in ('PLAN_GRANT','GRANT_EXPIRY')),0) g from credit_ledger_entries where user_id=$1",
    [userId],
  );
  return {
    grant: Number(w.g),
    purchased: Number(w.p),
    reserved: Number(w.r),
    granted: Number(l.g),
    balance: Number(w.g) + Number(w.p),
    total: Number(l.s),
  };
}
const slots = async (userId) =>
  Object.fromEntries(
    (
      await q(
        'select state, count(*)::int n from feature_usage_records where user_id=$1 group by 1',
        [userId],
      )
    ).map((r) => [r.state, r.n]),
  );
const rows = async (userId) =>
  await q(
    'select request_id, state, billing, charged_micro_usd c, refunded_micro_usd f, attempt from deep_research_admissions where user_id=$1',
    [userId],
  );

async function doubleSubmit() {
  const rs = await many(40, () => admit('starter-0', 'dbl-1'));
  const s = await slots('starter-0');
  check(
    'A1 same request 40x => one slot',
    s.RESERVED === 1 && (await rows('starter-0')).length === 1,
    `${tally(rs)} slots=${JSON.stringify(s)}`,
  );
}
async function monthlyLimit() {
  const rs = await many(40, (i) => admit('starter-1', `lim-${i}`));
  const s = await slots('starter-1');
  check(
    'A2 40 jobs at once, limit 10 => exactly 10 included',
    s.RESERVED === 10,
    `${tally(rs)} slots=${JSON.stringify(s)}`,
  );
}
async function paidRace() {
  const u = 'paid-0';
  await many(10, (i) => admit(u, `inc-${i}`));
  const before = await money(u);
  const rs = await many(20, (i) => admit(u, `pay-${i}`, { confirmedPaid: true }));
  const after = await money(u);
  const paid = rs.filter((r) => r.outcome === 'PAID').length;
  const spent = before.total - after.total;
  check(
    'A3 20 paid at once => only what the wallet covers, never negative',
    paid === Math.floor((3_000_000 + after.granted) / 1_000_000) &&
      after.balance >= 0 &&
      spent === paid * 1_000_000 &&
      after.purchased >= 0 &&
      after.reserved === 0,
    `${tally(rs)} spent=${spent} wallet=${JSON.stringify(after)}`,
  );
  const paidIds = (await rows(u))
    .filter((r) => r.billing === 'PAID' && r.state === 'ACTIVE')
    .map((r) => r.request_id);
  const rel = await many(30, (i) => settle(u, paidIds[0], 'RELEASE'));
  const afterRel = await money(u);
  check(
    'A4 30x release of one paid job => refunded once',
    afterRel.total - after.total === 1_000_000 && rel.every((r) => r.status === 200),
    `${tally(rel)} back=${afterRel.total - after.total}`,
  );
  const mix = await many(30, (i) => settle(u, paidIds[1], i % 2 ? 'CONSUME' : 'RELEASE'));
  const afterMix = await money(u);
  const row = (await rows(u)).find((r) => r.request_id === paidIds[1]);
  const back = afterMix.total - afterRel.total;
  check(
    'A5 consume vs release race => one winner, money matches',
    (row.state === 'RELEASED' && back === 1_000_000) || (row.state === 'CONSUMED' && back === 0),
    `state=${row.state} back=${back} ${tally(mix)}`,
  );
  const dbl = await many(20, () => admit(u, paidIds[2], { confirmedPaid: true }));
  check(
    'A6 resubmit of a paid job 20x => no second charge',
    (await money(u)).total === afterMix.total,
    tally(dbl),
  );
}
async function paidDoubleSubmit() {
  const u = 'paid-1';
  await many(10, (i) => admit(u, `inc-${i}`));
  const before = await money(u);
  const rs = await many(40, () => admit(u, 'one-paid', { confirmedPaid: true }));
  const spent = before.total - (await money(u)).total;
  check(
    'A7 same paid request 40x => charged once',
    spent === 1_000_000,
    `${tally(rs)} spent=${spent}`,
  );
}
async function releaseRacesAdmit() {
  const results = [];
  for (let round = 0; round < 6; round += 1) {
    const u = `paid-${2 + round}`;
    await many(10, (i) => admit(u, `inc-${i}`));
    const before = await money(u);
    await many(6, (j) =>
      (async () => {
        const id = `race-${j}`;
        const [a] = await Promise.all([
          new Promise((r) => setTimeout(r, j * 4)).then(() =>
            admit(u, id, { confirmedPaid: true }),
          ),
          new Promise((r) => setTimeout(r, round * 5)).then(() => settle(u, id, 'RELEASE')),
        ]);
        results.push(a);
      })(),
    );
    // research repeats a release until it is acknowledged
    for (let j = 0; j < 6; j += 1) await settle(u, `race-${j}`, 'RELEASE');
    const after = await money(u);
    const open = (await rows(u)).filter(
      (r) => r.request_id.startsWith('race-') && r.state !== 'RELEASED',
    );
    check(
      `A8.${round} release racing admit => no money or hold left`,
      after.total === before.total && after.reserved === 0 && open.length === 0,
      `lost=${before.total - after.total} open=${JSON.stringify(open.map((o) => o.state))}`,
    );
  }
  console.log(`     admit answers during race: ${tally(results)}`);
}
async function budgets() {
  const u = 'rich-0';
  const before = await money(u);
  const rs = await many(15, (i) =>
    admit(u, `bud-${i}`, { confirmedPaid: true, budgetMicroUsd: 2_000_000 }),
  );
  const mid = await money(u);
  check(
    'A9 15 bought budgets at once => each charged once, no slot taken',
    before.total - mid.total === 30_000_000 && Object.keys(await slots(u)).length === 0,
    tally(rs),
  );
  await many(15, (i) =>
    many(8, () => settle(u, `bud-${i}`, 'CONSUME', { spentMicroUsd: 500_000 })),
  );
  const after = await money(u);
  const perJob = (after.total - mid.total) / 15;
  check(
    'A10 8 parallel consumes per budget job => unused part returned once',
    perJob === 2_000_000 - Math.ceil((500_000 * 11_060) / 10_000),
    `returned/job=${perJob}`,
  );
  const u2 = 'rich-1';
  const b2 = await money(u2);
  await many(10, (i) => admit(u2, `bud-${i}`, { confirmedPaid: true, budgetMicroUsd: 2_000_000 }));
  await many(10, (i) =>
    many(8, (j) =>
      settle(
        u2,
        `bud-${i}`,
        j % 2 ? 'CONSUME' : 'RELEASE',
        j % 2 ? { spentMicroUsd: 500_000 } : {},
      ),
    ),
  );
  const a2 = await money(u2);
  let expected = 0;
  for (const r of await rows(u2)) expected += r.state === 'RELEASED' ? 0 : 553_000;
  check(
    'A11 consume vs release on budgets => money matches final state',
    b2.total - a2.total === expected,
    `spent=${b2.total - a2.total} expected=${expected}`,
  );
}
async function burst() {
  const started = Date.now();
  lat.length = 0;
  const jobs = [];
  for (let u = 0; u < 60; u += 1) for (let j = 0; j < 14; j += 1) jobs.push([u, j]);
  const flat = [];
  const wave = Number(process.env.WAVE ?? 50);
  for (let i = 0; i < jobs.length; i += wave) {
    const rs = await Promise.all(
      jobs
        .slice(i, i + wave)
        .flatMap(([u, j]) =>
          [0, 1].map(() => admit(`burst-${u}`, `b-${j}`, { confirmedPaid: true })),
        ),
    );
    flat.push(...rs);
  }
  const sorted = [...lat].sort((a, b) => a - b);
  console.log(
    `     burst ${flat.length} admits in ${Date.now() - started}ms p50=${sorted[sorted.length >> 1]} p95=${sorted[Math.floor(sorted.length * 0.95)]} max=${sorted.at(-1)} ${tally(flat)}`,
  );
  const bad = await q(
    `select user_id, count(*) filter (where billing='INCLUDED')::int inc, count(*) filter (where billing='PAID')::int paid, coalesce(sum(charged_micro_usd),0) c
     from deep_research_admissions where user_id like 'burst-%' and state='ACTIVE' group by 1
     having count(*) filter (where billing='INCLUDED') > 10 or count(*) filter (where billing='PAID') > 5`,
  );
  check(
    'A12 burst: nobody above 10 included or 5 paid',
    bad.length === 0,
    JSON.stringify(bad.slice(0, 3)),
  );
  // half the jobs deliver, half are cancelled, every settlement sent twice at once
  const active = await q(
    "select user_id, request_id from deep_research_admissions where user_id like 'burst-%' and state='ACTIVE'",
  );
  const settled = [];
  for (let i = 0; i < active.length; i += 60) {
    settled.push(
      ...(await Promise.all(
        active.slice(i, i + 60).flatMap((row, k) => {
          const kind = (i + k) % 2 ? 'CONSUME' : 'RELEASE';
          return [
            settle(row.user_id, row.request_id, kind),
            settle(row.user_id, row.request_id, kind),
          ];
        }),
      )),
    );
  }
  console.log(`     burst settle of ${active.length} jobs x2: ${tally(settled)}`);
}
async function heal() {
  const pending = await q(
    "select user_id, request_id from deep_research_admissions where state='PENDING'",
  );
  if (pending.length === 0) return;
  console.log(
    `     ${pending.length} PENDING rows; waiting for the stale limit, then releasing as research's sweep does`,
  );
  await new Promise((r) => setTimeout(r, 62_000));
  const out = [];
  for (let i = 0; i < pending.length; i += 25) {
    out.push(
      ...(await Promise.all(
        pending.slice(i, i + 25).map((p) => settle(p.user_id, p.request_id, 'RELEASE')),
      )),
    );
  }
  console.log(`     healed: ${tally(out)}`);
}
async function ledgerInvariants(tag) {
  const off = await q(`
    select w.user_id, w.purchased_micro_usd + w.grant_micro_usd as bal, w.reserved_micro_usd r,
      coalesce((select sum(grant_delta_micro_usd+purchased_delta_micro_usd) from credit_ledger_entries l where l.user_id=w.user_id and l.kind::text in ('PLAN_GRANT','GRANT_EXPIRY')),0) as granted,
      coalesce((select sum(charged_micro_usd - coalesce(refunded_micro_usd,0)) from deep_research_admissions a where a.user_id=w.user_id and a.state in ('ACTIVE','CONSUMED')),0) as kept,
      w.lifetime_consumed_micro_usd
    from user_credit_wallets w`);
  const starts = { paid: 3_000_000, burst: 5_000_000, rich: 100_000_000, starter: 0, free: 0 };
  const wrong = off.filter((r) => {
    const start = starts[r.user_id.split('-')[0]];
    return (
      start !== undefined &&
      (start + Number(r.granted) - Number(r.bal) !== Number(r.kept) || Number(r.r) !== 0)
    );
  });
  check(
    `${tag} every wallet = start - what its live jobs keep, nothing reserved`,
    wrong.length === 0,
    `${wrong.length} wrong ${JSON.stringify(wrong.slice(0, 5))}`,
  );
  const orphan = await q(`
    select f.user_id, f.state, a.state astate from feature_usage_records f
    left join deep_research_admissions a on a.feature_usage_id = f.id
    where f.feature='DEEP_RESEARCH' and ((f.state='RESERVED' and (a.id is null or a.state<>'ACTIVE')) or (f.state='CONSUMED' and (a.id is null or a.state<>'CONSUMED')))`);
  check(
    `${tag} no orphan monthly slot`,
    orphan.length === 0,
    `${orphan.length} ${JSON.stringify(orphan.slice(0, 3))}`,
  );
  const pend = await q(
    "select state, count(*)::int n from deep_research_admissions where state='PENDING' group by 1",
  );
  check(`${tag} no admission stuck PENDING`, pend.length === 0, JSON.stringify(pend));
}

(async () => {
  await db.connect();
  const only = process.argv[2] ?? 'all';
  {
    for (const step of only === 'all'
      ? [doubleSubmit, monthlyLimit, paidRace, paidDoubleSubmit, releaseRacesAdmit, budgets, burst]
      : [burst]) {
      try {
        await step();
      } catch (error) {
        check(step.name, false, String(error.stack));
      }
    }
  }
  await ledgerInvariants('BEFORE-HEAL');
  await heal();
  await ledgerInvariants('END');
  console.log(`failed checks: ${failed}`);
  await db.end();
})();
