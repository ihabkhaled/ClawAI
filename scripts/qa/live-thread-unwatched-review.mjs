#!/usr/bin/env node
// Live proof (2026-11-29): an edit review nobody polled no longer locks a Thread. Local dev stack
// only. It inserts a PENDING edit revision into one of the admin's own local Threads (never
// production), calls the real owner API, checks the verdict was recorded, then removes the row.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-thread-unwatched-review.mjs
import { execFileSync } from 'node:child_process';

const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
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
const state = await call('GET', `/thread-publications/${picked}/generation-state`, token);
check('owner state loads', state.status === 200, `HTTP ${state.status}`);

const revisionId = 'qaunwatched0000000000000001';
const cleanup = () => sql(`delete from thread_publication_revisions where id='${revisionId}';`);
cleanup();
sql(
  `insert into thread_publication_revisions (id, publication_id, revision, title, content, content_hash, review_status, safety_status, safety_reasons, index_eligible, revalidation_job_id, created_at) select '${revisionId}', publication_id, max(revision)+1, 'QA', '{"markdown":"# QA","citations":[]}'::jsonb, 'qa-hash', 'PENDING', 'APPROVED', '[]'::jsonb, false, 'cmxqaunwatchedmissingjob1', now() from thread_publication_revisions where publication_id='${picked}' group by publication_id;`,
);
try {
  const loaded = await call('GET', `/thread-publications/${picked}/generation-state`, token);
  check(
    'loading the page records the lost review',
    loaded.status === 200 && loaded.data?.pendingRevisionId === null,
    `HTTP ${loaded.status}, pendingRevisionId=${String(loaded.data?.pendingRevisionId)}`,
  );
  const row = sql(
    `select review_status, validated_at is not null from thread_publication_revisions where id='${revisionId}';`,
  );
  check('the stuck edit is closed', row === 'STALE|t', row);
  const review = await call(
    'GET',
    `/thread-publications/${picked}/revisions/${revisionId}/revalidation-state`,
    token,
  );
  check(
    'its state still reads',
    review.status === 200,
    `HTTP ${review.status} ${review.data?.status}`,
  );
} finally {
  cleanup();
}
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
