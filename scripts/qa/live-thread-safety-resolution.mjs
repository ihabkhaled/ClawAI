#!/usr/bin/env node
// Live proof (2026-11-29): a draft blocked for a public bank account can be fixed by hiding only
// that part, or by an explicit consent. Local dev stack only: it inserts blocked revisions into one
// of the admin's own local Threads, calls the real owner API, then restores it. Test values are the
// public documentation examples.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-thread-safety-resolution.mjs
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const IBAN = 'GB82WEST12345698765432';
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const sql = (query) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'claw-pg-threads',
      'sh',
      '-c',
      'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -v ON_ERROR_STOP=1',
    ],
    { input: query },
  )
    .toString()
    .trim();
const call = async (method, path, token, body) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const login = await call('POST', '/auth/login', null, {
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});
const token = login.data?.tokens?.accessToken;
const ownerId = String(login.data?.user?.id ?? '');
if (!token || !/^[a-z0-9_-]+$/iu.test(ownerId)) throw new Error(`login failed ${login.status}`);

const picked = sql(
  `select p.id from thread_publications p where p.owner_id='${ownerId}' and p.generation_job_id is not null and p.status in ('PUBLISHED','UNPUBLISHED','READY_FOR_REVIEW') and exists (select 1 from thread_publication_revisions r where r.publication_id=p.id) order by p.updated_at desc limit 1;`,
);
if (!picked) throw new Error('the local admin owns no generated Thread');
const [status, consents] = sql(
  `select status, safety_consents::text from thread_publications where id='${picked}';`,
).split('|');
const lastRevision = sql(
  `select max(revision) from thread_publication_revisions where publication_id='${picked}';`,
);
const ready = sql(
  `select coalesce(string_agg(id, ','), '') from thread_publication_revisions where publication_id='${picked}' and review_status='READY_FOR_REVIEW';`,
);
const restore = () => {
  sql(
    `delete from thread_publication_revisions where publication_id='${picked}' and revision > ${Number(lastRevision)};`,
  );
  for (const id of ready.split(',').filter(Boolean)) {
    sql(
      `update thread_publication_revisions set review_status='READY_FOR_REVIEW', index_eligible=true where id='${id}';`,
    );
  }
  sql(
    `update thread_publications set status='${status}', safety_consents='${consents.replaceAll("'", "''")}' where id='${picked}';`,
  );
};
const insertBlocked = (id) =>
  sql(
    `insert into thread_publication_revisions (id, publication_id, revision, title, content, content_hash, review_status, safety_status, safety_reasons, index_eligible, judge_score, critic_score, validated_at, created_at) select '${id}', publication_id, max(revision)+1, 'QA appeal', '${JSON.stringify({ markdown: `# QA appeal\n\nDonate to IBAN ${IBAN} today.`, citations: [{ evidenceId: 'qa1', url: 'https://example.com/a' }] })}'::jsonb, 'qa-${id}', 'PENDING', 'REVIEW_REQUIRED', '["POSSIBLE_PII"]'::jsonb, false, 88, 80, now(), now() from thread_publication_revisions where publication_id='${picked}' group by publication_id;`,
  );
const resolve = (action, extra = {}) =>
  call('POST', `/thread-publications/${picked}/safety-resolution`, token, {
    action,
    capMicroUsd: 500000,
    idempotencyKey: randomUUID(),
    correlationId: randomUUID(),
    ...extra,
  });
const latestContent = () =>
  sql(
    `select safety_status, review_status, content->>'markdown' from thread_publication_revisions where publication_id='${picked}' order by revision desc limit 1;`,
  );

try {
  insertBlocked('qasafety0000000000000000001');
  const blocked = await call('GET', `/thread-publications/${picked}/generation-state`, token);
  const block = blocked.data?.safetyBlock;
  check(
    'the page is told it can hide or keep the account',
    block?.canRedact === true && block?.canConsent === true,
    `HTTP ${blocked.status}`,
  );
  const unconfirmed = await resolve('CONSENT');
  check(
    'a consent without the confirmation is refused',
    unconfirmed.status === 400,
    `HTTP ${unconfirmed.status}`,
  );
  const hidden = await resolve('REDACT');
  check(
    'hiding approves at once',
    hidden.status === 201 && hidden.data?.status === 'READY_FOR_REVIEW',
    `HTTP ${hidden.status} ${hidden.data?.status}`,
  );
  const afterHide = latestContent();
  check(
    'only the account is masked',
    afterHide.startsWith('APPROVED|READY_FOR_REVIEW|') &&
      afterHide.includes('IBAN GB••••5432 today.') &&
      !afterHide.includes(IBAN),
  );
  const again = await resolve('REDACT');
  check(
    'nothing left to resolve is refused',
    again.status === 409 && again.data?.code === 'THREAD_SAFETY_NOT_BLOCKED',
    `HTTP ${again.status}`,
  );

  insertBlocked('qasafety0000000000000000002');
  const kept = await resolve('CONSENT', { acknowledged: true });
  check(
    'consent approves the text as written',
    kept.status === 201 && latestContent().includes(IBAN),
    `HTTP ${kept.status}`,
  );
  const stored = sql(`select safety_consents::text from thread_publications where id='${picked}';`);
  check(
    'only a hash of the value is recorded',
    stored.includes('"kind": "IBAN"') && !stored.includes(IBAN),
  );
} finally {
  restore();
}
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
