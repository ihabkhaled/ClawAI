#!/usr/bin/env node
// Live proof (2026-11-29): a Thread about a story abroad is researched in that country's language
// too. Local dev stack only; uses the admin from .env. Starts a real generation, waits until the
// research step ran, then cancels and deletes it, so no author or reviewer is called.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-thread-local-research.mjs
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sql = (container, query) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      container,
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
if (!token) throw new Error(`login failed ${login.status}`);

const topic = 'A road bridge collapsed in Egypt after its safety inspections were skipped';
const chat = await call('POST', '/chat-threads', token, {
  title: 'QA bridge story',
  useMemory: false,
});
await call('POST', '/chat-messages', token, {
  threadId: chat.data?.id,
  content: `${topic}. Give me three short points to research.`,
  routingMode: 'MANUAL_MODEL',
  provider: 'OLLAMA',
  model: 'deepseek-v4.1-flash',
});
await wait(15_000);
const { team } = (await call('GET', '/thread-publications/recommended-team', token)).data;
const role = (id, seat) => ({
  id,
  ...seat,
  maxOutputTokens: 2048,
  fallbacks: seat.fallbacks ?? [],
});
const startedAt = new Date().toISOString();
const started = await call('POST', '/thread-publications/generations', token, {
  capMicroUsd: 1_000_000,
  sourceThreadId: chat.data?.id,
  idempotencyKey: randomUUID(),
  correlationId: randomUUID(),
  publicIntentVersion: 'threads-public-v1',
  contentLocale: 'en',
  topic,
  publicationType: 'article',
  authors: team.authors.map((seat, index) => role(`author-${index + 1}`, seat)),
  judge: role('judge', team.judge),
  critic: role('critic', team.critic),
});
check(
  'generation started',
  started.status === 201 || started.status === 202,
  `HTTP ${started.status} ${started.data?.code ?? ''}`,
);
const { publicationId, jobId } = started.data ?? {};
if (!publicationId) process.exit(1);
try {
  let done = false;
  for (let i = 0; i < 90 && !done; i += 1) {
    await wait(3000);
    done =
      sql(
        'claw-pg-thread-generation',
        `select count(*) from thread_generation_steps where job_id='${jobId.replaceAll(/[^a-z0-9]/giu, '')}' and stage='RESEARCH' and outcome in ('SUCCEEDED','FAILED') and role_kind='RESEARCH' and code is null;`,
      ) !== '0';
  }
  check('research ran', done);
  const rows = sql(
    'claw-pg-research',
    `select coalesce(filters::text,'{}') || '|' || query from search_runs where "startedAt" > '${startedAt}' order by "startedAt";`,
  )
    .split('\n')
    .filter(Boolean);
  const local = rows.filter((row) => /"language"/u.test(row.split('|')[0] ?? ''));
  const arabic = local.filter(
    (row) =>
      /\p{Script=Arabic}/u.test(row) &&
      /"language":\s*"ar"/u.test(row) &&
      /"country":\s*"eg"/u.test(row),
  );
  check(
    'more than the six English queries were searched',
    rows.length > 6,
    `${rows.length} searches`,
  );
  check(
    'Arabic queries went out for Egypt',
    arabic.length >= 1,
    `${arabic.length} ar-eg of ${local.length} local`,
  );
  for (const row of local.slice(0, 6)) console.log(`   ${row.slice(0, 160)}`);
} finally {
  await call('POST', `/thread-publications/${publicationId}/cancel-generation`, token);
  await wait(8000);
  let removed = { status: 0 };
  for (let i = 0; i < 20 && removed.status !== 200; i += 1) {
    await wait(5000);
    removed = await call('DELETE', `/thread-publications/${publicationId}`, token);
  }
  console.log(`cleanup: publication delete HTTP ${removed.status}`);
  await call('DELETE', `/chat-threads/${chat.data?.id}`, token);
}
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
