#!/usr/bin/env node
// Acceptance test of the shared meter, batch M3 (docs/implementation/shared-meter-plan.md, ADR-238 part 3):
// daily chat and message counts survive deletes, Stop ends an agent run's model call and bills it once,
// a hand-picked local model is priced on a cost-class plan, Compare on AUTO research runs without the
// feature, and the web search / web fetch plan allowance is enforced. Local dev stack only.
// It creates throw-away users and throw-away plans (no seeded plan or limit is edited), changes only
// their own counters and rules, and removes everything it created. A few tiny Gemini calls.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-shared-meter-m3.mjs
// Also (2026-11-30): the web Stop aborts a local Ollama and an Ollama Cloud call (`webstop`, one tiny Cloud
// call), and a retried agent start replays instead of answering 409 (`replay`).
// Optional: QA_SECTIONS=limits,stop,webstop,replay,research,access (default: all), or `replicas` for the cross-replica
// Stop alone. That check needs a second chat-service replica (CHAT_SERVICE_REPLICAS=2), else it is
// reported SKIPPED.
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');
const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (new URL(BASE).hostname !== 'claw.local') throw new Error('local dev stack only');
const HEADLESS = join(ROOT, 'apps/claw-coding-agent/dist/headless.mjs');
const CA = process.env.NODE_EXTRA_CA_CERTS ?? join(ROOT, 'certs/rootCA.pem');
const MODEL = process.env.LIVE_QA_MODEL ?? 'gemini-2.5-flash-lite';
const SECOND_MODEL = 'gemini-2.5-flash';
const LOCAL_MODEL = process.env.LIVE_QA_LOCAL_MODEL ?? 'llama3.2:1b';
const SECTIONS = new Set(
  (process.env.QA_SECTIONS ?? 'limits,stop,webstop,replay,research,access').split(','),
);
const CLOUD_OLLAMA_MODEL = process.env.LIVE_QA_CLOUD_OLLAMA_MODEL ?? 'gpt-oss:20b';
const RACE_ROUNDS = Number(process.env.QA_RACE_ROUNDS ?? 16);
const RACE_FROM_MS = Number(process.env.QA_RACE_FROM_MS ?? 330);
const RACE_STEP_MS = Number(process.env.QA_RACE_STEP_MS ?? 20);
const JOURNAL_PREFIX = 'chat:runtime:v2:{runtime-v2}:run:';
const TERMINALS = ['run.completed', 'run.failed', 'run.paused', 'run.cancelled'];
const LONG_PROMPT =
  'Write a story of about 2500 words about a lighthouse keeper. Plain text only. Do not use any tool.';
const SHORT_PROMPT = 'Reply with the single word PONG. Do not use any tool.';
const WALLET_MICRO_USD = 60_000;
const REPLICA_ROUNDS = 4;
const POLL_TRIES = 80;
const POLL_MS = 750;
const SETTLE_MS = 4_000;

const results = [];
const skipped = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
};
const skip = (name, reason) => {
  skipped.push(name);
  console.log(`SKIP  ${name}  (${reason})`);
};
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const poll = async (probe, tries = POLL_TRIES, every = POLL_MS) => {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const value = await probe();
    if (value) return value;
    await wait(every);
  }
  return undefined;
};
const safeId = (value) => {
  if (!/^[\w-]{8,80}$/u.test(String(value))) throw new Error('unexpected id');
  return String(value);
};

const call = async (token, method, path, body) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data: data?.data ?? data };
};
const code = (res) => res.data?.code ?? '';

const psql = (container, query) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'sh',
      '-c',
      'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"',
    ],
    { input: query, encoding: 'utf8' },
  ).trim();
const rowsOf = (container, query) => {
  const raw = psql(container, query);
  return raw ? raw.split('\n').map((line) => line.split('|')) : [];
};
const scalar = (container, query) => Number(psql(container, query) || 0);
const redis = (...args) =>
  execFileSync(
    'docker',
    [
      'exec',
      'claw-redis',
      'sh',
      '-c',
      'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli --no-auth-warning "$@"',
      'sh',
      ...args,
    ],
    { encoding: 'utf8' },
  ).trim();

// ── chat-service logs, from every replica ───────────────────────────────────

const replicas = execFileSync(
  'docker',
  ['ps', '--filter', 'label=claw.service=chat-service', '--format', '{{.Names}}'],
  { encoding: 'utf8' },
)
  .split('\n')
  .filter(Boolean)
  .sort();
const logLines = [];
const followers = replicas.map((replica) => {
  const child = spawn('docker', ['logs', '-f', '--since', '1s', replica], { windowsHide: true });
  for (const stream of [child.stdout, child.stderr]) {
    let rest = '';
    stream.on('data', (chunk) => {
      const parts = (rest + chunk.toString('utf8')).split('\n');
      rest = parts.pop() ?? '';
      for (const line of parts) {
        // eslint-disable-next-line no-control-regex
        logLines.push({ replica, at: Date.now(), text: line.replaceAll(/\u001b\[[\d;]*m/gu, '') });
      }
    });
  }
  return child;
});
const logAfter = (index, needle) =>
  logLines.slice(index).find((line) => line.text.includes(needle));
const waitForLog = (index, needle, tries = 600, every = 25) =>
  poll(() => logAfter(index, needle), tries, every);

// ── throw-away plans and users ──────────────────────────────────────────────

const adminLogin = await call(null, 'POST', '/auth/login', {
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});
const admin = adminLogin.data?.tokens?.accessToken;
if (!admin) throw new Error(`admin login failed ${adminLogin.status}`);

const suffix = randomBytes(4).toString('hex');
const initialPassword = `Qa-${randomBytes(12).toString('base64url')}9a!`;
const password = `Qa-${randomBytes(12).toString('base64url')}9a!`;
const plans = [];
const users = [];
const providerIds = [];

const createPlan = async (label, overrides, access) => {
  const created = await call(admin, 'POST', '/admin/plans', {
    name: `QA shared meter ${label} ${suffix}`,
    slug: `qa-meter-${label}-${suffix}`,
    isPublic: false,
    dailyTokenQuota: 500_000,
    weeklyTokenQuota: 2_000_000,
    monthlyTokenQuota: 4_000_000,
    allowCompareMode: true,
    allowResearchMode: true,
    ...overrides,
  });
  if (created.status >= 300) {
    throw new Error(`create plan ${label}: ${created.status} ${JSON.stringify(created.data)}`);
  }
  const id = safeId(created.data.id);
  plans.push(id);
  const set = await call(admin, 'PUT', `/admin/plans/${id}/model-access`, access);
  if (set.status >= 300) throw new Error(`model access ${label}: ${set.status} ${code(set)}`);
  return id;
};

const createUser = async (label) => {
  const email = `qa-shared-meter-${label}-${suffix}@claw.local`;
  const created = await call(admin, 'POST', '/users', {
    email,
    username: `qa_meter_${label}_${suffix}`,
    password: initialPassword,
  });
  if (created.status >= 300) throw new Error(`create user ${label} failed ${created.status}`);
  const user = { id: safeId(created.data.id), email, label, token: '' };
  users.push(user);
  await signIn(user, initialPassword);
  // An admin-made account must change its password before anything else answers it (ADR-265).
  const changed = await call(user.token, 'PATCH', '/users/me/password', {
    currentPassword: initialPassword,
    newPassword: password,
  });
  if (changed.status >= 300) throw new Error(`password change ${label} failed ${changed.status}`);
  await signIn(user);
  return user;
};
// The edge allows a dozen sign-ins a minute, so a 429 here is waited out.
const signIn = async (user, secret = password) => {
  let res;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    res = await call(null, 'POST', '/auth/login', {
      email: user.email,
      password: secret,
      clientKind: 'WEB',
    });
    if (res.status !== 429) break;
    await wait(7_000);
  }
  if (res.status >= 300) throw new Error(`login ${user.label} failed ${res.status}`);
  user.token = res.data.tokens.accessToken;
};
const psqlPlanId = (slug) =>
  safeId(
    psql('claw-pg-auth', `select id from plans where slug='${slug.replaceAll(/[^a-z-]/gu, '')}';`),
  );

const assign = async (user, planId) => {
  const res = await call(admin, 'POST', `/admin/plans/users/${user.id}/assign`, {
    planId,
    durationDays: 2,
    grantReason: 'shared meter live QA',
  });
  if (res.status >= 300) throw new Error(`assign ${user.label}: ${res.status} ${code(res)}`);
};

// ── chat helpers ────────────────────────────────────────────────────────────

const newThread = (user, title = 'm3 qa') =>
  call(user.token, 'POST', '/chat-threads', { title, useMemory: false });
const mustThread = async (user, title) => {
  const res = await newThread(user, title);
  if (res.status >= 300) throw new Error(`create thread ${res.status} ${code(res)}`);
  return safeId(res.data.id);
};
const send = (user, threadId, extra = {}) =>
  call(user.token, 'POST', '/chat-messages', {
    threadId,
    content: 'Reply with the single word PONG.',
    routingMode: 'MANUAL_MODEL',
    provider: 'GEMINI',
    model: MODEL,
    ...extra,
  });
const threadIds = (user) =>
  rowsOf('claw-pg-chat', `select id from chat_threads where user_id='${user.id}';`).map(
    ([id]) => id,
  );
const deleteAllThreads = async (user) =>
  Promise.all(threadIds(user).map((id) => call(user.token, 'DELETE', `/chat-threads/${id}`)));

const usageDay = `to_char(now() at time zone 'utc', 'YYYY-MM-DD')`;
const counter = (user, kind) =>
  scalar(
    'claw-pg-chat',
    `select coalesce(sum(used),0) from chat_daily_usage where user_id='${user.id}' and kind='${kind}' and day=${usageDay};`,
  );
const setCounter = (user, kind, used) =>
  psql(
    'claw-pg-chat',
    `insert into chat_daily_usage (user_id, day, kind, used) values ('${user.id}', ${usageDay}, '${kind}', ${Number(used)})
     on conflict (user_id, day, kind) do update set used = excluded.used;`,
  );
const storedUserMessages = (user) =>
  scalar(
    'claw-pg-chat',
    `select count(*) from chat_messages m join chat_threads t on t.id=m.thread_id where t.user_id='${user.id}' and m.role='USER';`,
  );
const assistantMessages = (threadId) =>
  scalar(
    'claw-pg-chat',
    `select count(*) from chat_messages where thread_id='${safeId(threadId)}' and role='ASSISTANT';`,
  );
/** Waits for every sent turn of a thread to be answered, so no background call is left running. */
const answered = (threadId, count) => poll(() => assistantMessages(threadId) >= count, 120, 750);

// ── agent runs through the public runtime routes ────────────────────────────

const toolDefinitions = [
  {
    schemaVersion: '2.0',
    name: 'workspace.read',
    version: '1.0.0',
    description: 'Read a bounded fixture.',
    operations: ['read'],
    riskClasses: ['inspect'],
    targetIds: ['runtime_target_00001'],
    inputSchema: { type: 'object', additionalProperties: false },
  },
];
const EPOCHS = { account: 1, workspace: 1, target: 1, policy: 1 };
const startBody = (threadId, prompt, model = MODEL, id = randomBytes(8).toString('hex')) => ({
  schemaVersion: '2.0',
  threadId,
  clientRequestId: `qa_request_${id}`,
  idempotencyKey: `qa_idempotency_${id}`,
  prompt,
  manifestHash: `sha256:${'a'.repeat(64)}`,
  toolCatalogHash: `sha256:${createHash('sha256').update(JSON.stringify(toolDefinitions)).digest('hex')}`,
  toolDefinitions,
  provider: 'GEMINI',
  model,
  epochs: EPOCHS,
  budget: {
    maxModelTurns: 2,
    maxToolCalls: 2,
    maxToolRounds: 1,
    maxRepairAttempts: 1,
    maxRuntimeMs: 120_000,
    maxOutputBytes: 65_536,
    maxToolResultBytes: 32_768,
  },
});
const startRun = (user, body) => call(user.token, 'POST', '/chat-messages/runtime/runs', body);
const mustStart = async (user, threadId, prompt) => {
  const res = await startRun(user, startBody(threadId, prompt));
  if (res.status >= 300) throw new Error(`start run ${res.status} ${code(res)}`);
  return { runId: res.data.runId, generation: res.data.generation, threadId };
};
const cancelBody = (run, key = `qa_cancel_${randomBytes(8).toString('hex')}`) => ({
  generation: run.generation,
  idempotencyKey: key,
  epochs: EPOCHS,
  requestedAt: new Date().toISOString(),
});
const cancelPath = (run, threadId = run.threadId) =>
  `/chat-messages/runtime/runs/${run.runId}/cancel?threadId=${threadId}`;
const stop = (token, run, body = cancelBody(run), threadId = run.threadId) =>
  call(token, 'POST', cancelPath(run, threadId), body);

const journal = (runId) =>
  redis('ZRANGE', `${JOURNAL_PREFIX}${runId}:events`, '0', '-1')
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line));
const terminals = (runId) =>
  journal(runId)
    .map((event) => event.type)
    .filter((type) => TERMINALS.includes(type));
const ended = (runId) => poll(() => terminals(runId).length > 0, 120, 500);

/**
 * Resolves once the run's model request has left for the provider: the run registers its Stop key
 * and the same replica then logs the provider POST.
 */
const dispatched = async (from, run) => {
  const registered = await waitForLog(from, `stream run registered key=runtime-v2:${run.runId}`);
  if (!registered) return undefined;
  const index = logLines.indexOf(registered);
  const posted = await poll(
    () =>
      logLines
        .slice(index)
        .find(
          (line) =>
            line.replica === registered.replica &&
            line.text.includes('callCloudProvider: sending POST'),
        ),
    600,
    25,
  );
  return posted ? { replica: registered.replica, at: posted.at } : undefined;
};

// ── what auth says about the money ──────────────────────────────────────────

const usageRows = (user) =>
  rowsOf(
    'claw-pg-auth',
    `select request_id, reservation_id, state, raw_input_tokens + raw_cached_tokens + raw_cache_write_tokens,
       raw_output_tokens + raw_reasoning_tokens, coalesce(workflow,''), is_payg, is_free_allowance,
       coalesce(actual_cost_micro_usd, 0), credit_grant_micro_usd + credit_purchased_micro_usd
     from weighted_usage_records where user_id='${user.id}' order by created_at;`,
  ).map(([requestId, reservationId, state, input, output, workflow, payg, free, cost, held]) => ({
    requestId,
    reservationId,
    state,
    input: Number(input),
    output: Number(output),
    workflow,
    payg: payg === 't',
    free: free === 't',
    cost: Number(cost),
    held: Number(held),
  }));
const runRows = (user, runId) => usageRows(user).filter((row) => row.requestId.startsWith(runId));
const ledgerTotals = (user) => {
  const [[tokens, requests]] = rowsOf(
    'claw-pg-auth',
    `select coalesce(sum(total_tokens),0), coalesce(sum(request_count),0) from token_usage_ledger where user_id='${user.id}';`,
  );
  return { tokens: Number(tokens), requests: Number(requests) };
};
const dayUsed = async (user) => {
  const res = await call(user.token, 'GET', '/auth/me/entitlements');
  return res.data?.quota?.windows?.find((entry) => entry.window === 'DAY')?.used ?? -1;
};
const wallet = (user) => {
  const rows = rowsOf(
    'claw-pg-auth',
    `select reserved_micro_usd, purchased_micro_usd, grant_micro_usd from user_credit_wallets where user_id='${user.id}';`,
  );
  const [reserved = '0', purchased = '0', grant = '0'] = rows[0] ?? [];
  return { reserved: Number(reserved), balance: Number(purchased) + Number(grant) };
};
const holdEntries = (reservationId) =>
  Object.fromEntries(
    rowsOf(
      'claw-pg-auth',
      `select kind, count(*) from credit_ledger_entries where reservation_id='${safeId(reservationId)}' group by kind;`,
    ).map(([kind, count]) => [kind, Number(count)]),
  );
const openHolds = (user) => usageRows(user).filter((row) => row.state === 'RESERVED').length;
const holdText = (entries) =>
  Object.entries(entries)
    .map(([kind, count]) => `${kind}x${count}`)
    .join(' ') || 'no wallet entry';
/** A wallet hold is closed exactly once: one hold, one release of it, at most one charge. */
const closedOnce = (entries) =>
  entries.RESERVATION === 1 && entries.RESERVATION_RELEASE === 1 && (entries.CONSUMPTION ?? 0) <= 1;

const money = async (user) => ({
  ledger: ledgerTotals(user),
  day: await dayUsed(user),
  balance: wallet(user).balance,
  rows: usageRows(user).length,
});

// ── 1. daily chat and message limits survive deletes ────────────────────────

async function checkDailyLimits(user) {
  const CHATS = 4;
  const MESSAGES = 3;
  const first = [];
  for (let index = 0; index < CHATS; index += 1) first.push(await newThread(user));
  const over = await newThread(user);
  check(
    'chat limit: the plan allows exactly its chats a day',
    first.every((res) => res.status === 201) &&
      over.data?.code === 'PLAN_DAILY_CHAT_LIMIT_EXCEEDED',
    `created ${first.map((res) => res.status).join(',')} then ${over.status} ${code(over)}`,
  );

  const single = await call(user.token, 'DELETE', `/chat-threads/${first[0].data.id}`);
  const afterSingle = await newThread(user);
  check(
    'chat limit: a single delete gives nothing back',
    single.status === 200 && afterSingle.data?.code === 'PLAN_DAILY_CHAT_LIMIT_EXCEEDED',
    `delete ${single.status}, create ${afterSingle.status} ${code(afterSingle)}`,
  );

  const bulk = await deleteAllThreads(user);
  const afterBulk = await newThread(user);
  check(
    'chat limit: deleting every chat at once gives nothing back',
    bulk.every((res) => res.status === 200) &&
      threadIds(user).length === 0 &&
      afterBulk.data?.code === 'PLAN_DAILY_CHAT_LIMIT_EXCEEDED' &&
      counter(user, 'CHAT') === CHATS,
    `${bulk.length} parallel deletes, stored 0, counter ${counter(user, 'CHAT')}/${CHATS}, create ${code(afterBulk)}`,
  );

  setCounter(user, 'CHAT', CHATS - 1);
  const racing = await Promise.all(Array.from({ length: 8 }, () => newThread(user)));
  const won = racing.filter((res) => res.status === 201);
  check(
    'chat limit: 8 parallel creates at the last slot admit exactly one',
    won.length === 1 &&
      counter(user, 'CHAT') === CHATS &&
      threadIds(user).length === 1 &&
      racing.every((res) => res.status === 201 || code(res) === 'PLAN_DAILY_CHAT_LIMIT_EXCEEDED'),
    `201 x${won.length}, statuses ${racing.map((res) => res.status).join(',')}, counter ${counter(user, 'CHAT')}`,
  );

  // Messages: the chat counter (this user's own) is reset when a new thread is needed.
  const threadId = won[0].data.id;
  const sends = [];
  for (let index = 0; index < MESSAGES; index += 1) {
    sends.push(await send(user, threadId));
    await answered(threadId, index + 1);
  }
  const refused = await send(user, threadId);
  check(
    'message limit: the plan allows exactly its messages a day',
    sends.every((res) => res.status === 201) &&
      refused.data?.code === 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
    `sent ${sends.map((res) => res.status).join(',')} then ${refused.status} ${code(refused)}`,
  );

  const firstUser = psql(
    'claw-pg-chat',
    `select id from chat_messages where thread_id='${safeId(threadId)}' and role='USER' order by created_at limit 1;`,
  );
  const edit = await call(user.token, 'POST', `/chat-messages/${firstUser}/edit`, {
    content: 'Reply with the single word PING.',
  });
  await wait(SETTLE_MS);
  await answered(threadId, 1);
  const afterEdit = await send(user, threadId);
  check(
    'message limit: edit-and-rerun deletes later turns and gives nothing back',
    edit.status < 300 &&
      storedUserMessages(user) === 1 &&
      counter(user, 'MESSAGE') === MESSAGES &&
      afterEdit.data?.code === 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
    `edit ${edit.status}, stored ${storedUserMessages(user)}, counter ${counter(user, 'MESSAGE')}/${MESSAGES}, send ${code(afterEdit)}`,
  );

  const rewind = await call(user.token, 'POST', `/chat-threads/${threadId}/rewind`, {
    afterMessageId: firstUser,
  });
  const afterRewind = await send(user, threadId);
  check(
    'message limit: rewind gives nothing back',
    rewind.status === 200 && afterRewind.data?.code === 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
    `rewind ${rewind.status} deleted ${rewind.data?.deletedCount ?? rewind.data?.deleted ?? '?'}, send ${code(afterRewind)}`,
  );

  await call(user.token, 'DELETE', `/chat-threads/${threadId}`);
  setCounter(user, 'CHAT', 0);
  const fresh = await mustThread(user, 'after single delete');
  const afterDelete = await send(user, fresh);
  const agentAfterDelete = await startRun(user, startBody(fresh, SHORT_PROMPT));
  check(
    'message limit: deleting the thread gives nothing back, over HTTP and for an agent run',
    storedUserMessages(user) === 0 &&
      afterDelete.data?.code === 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED' &&
      agentAfterDelete.data?.code === 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
    `stored 0, web ${afterDelete.status} ${code(afterDelete)}, agent ${agentAfterDelete.status} ${code(agentAfterDelete)}`,
  );

  // An agent run's own message survives the delete of its thread.
  setCounter(user, 'MESSAGE', MESSAGES - 1);
  const body = startBody(fresh, SHORT_PROMPT);
  const run = await startRun(user, body);
  const replay = await startRun(user, body);
  // A replay answers either with the same run or, today, with RUNTIME_REPLAY_CONFLICT (a defect older
  // than M3: the start fingerprint holds a new message id each time). Either way it must count nothing.
  check(
    'agent run: a replayed start never counts a second message or starts a second run',
    run.status < 300 &&
      (replay.status < 300
        ? replay.data?.runId === run.data?.runId
        : code(replay) === 'RUNTIME_REPLAY_CONFLICT') &&
      counter(user, 'MESSAGE') === MESSAGES &&
      storedUserMessages(user) === 1,
    `start ${run.status}, replay ${replay.status} ${code(replay)}, counter ${counter(user, 'MESSAGE')}, stored ${storedUserMessages(user)}`,
  );
  await ended(run.data.runId);
  await wait(SETTLE_MS);
  await call(user.token, 'DELETE', `/chat-threads/${fresh}`);
  const next = await mustThread(user, 'after agent run delete');
  const webAfterAgent = await send(user, next);
  const agentAfterAgent = await startRun(user, startBody(next, SHORT_PROMPT));
  check(
    'agent run: deleting its thread does not give its message back',
    webAfterAgent.data?.code === 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED' &&
      agentAfterAgent.data?.code === 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
    `run ${terminals(run.data.runId).join(',')}, web ${code(webAfterAgent)}, agent ${code(agentAfterAgent)}`,
  );

  setCounter(user, 'MESSAGE', MESSAGES - 1);
  const lastSlot = await Promise.all([
    ...Array.from({ length: 3 }, () => send(user, next)),
    ...Array.from({ length: 3 }, () => startRun(user, startBody(next, SHORT_PROMPT))),
  ]);
  const admitted = lastSlot.filter((res) => res.status < 300);
  check(
    'message limit: parallel web sends and agent starts at the last slot admit exactly one',
    admitted.length === 1 &&
      counter(user, 'MESSAGE') === MESSAGES &&
      storedUserMessages(user) === 1,
    `admitted ${admitted.length}, statuses ${lastSlot.map((res) => res.status).join(',')}, counter ${counter(user, 'MESSAGE')}, stored ${storedUserMessages(user)}`,
  );
  if (admitted[0]?.data?.runId) await ended(admitted[0].data.runId);
  await wait(SETTLE_MS);
}

// ── 2. Stop on a coding agent run ───────────────────────────────────────────

const failureLines = (from, needle) =>
  logLines.slice(from).filter((line) => line.text.includes(needle));
const ESCAPED_ERRORS = ['Failed to handle message.routed', 'RUN_TERMINAL'];

const PROVIDER_HOSTNAME = 'generativelanguage.googleapis.com';

/**
 * The hostname of the URL a log line says a response came from, read by parsing it. Looking for the name anywhere in
 * the text would also accept another host, or a path, that merely contains it.
 */
const respondingHostname = (text) => {
  const url = /\bfrom (https?:\/\/[\w.~:/?#@!$&()*+,;=%-]+)/.exec(text)?.[1];
  return url !== undefined && URL.canParse(url) ? new URL(url).hostname : undefined;
};

/** Order within one replica's log: did the provider's response arrive before the abort? */
const answeredBeforeAbort = (from, aborted) =>
  logLines
    .slice(from, logLines.indexOf(aborted))
    .some(
      (line) =>
        line.replica === aborted.replica &&
        line.text.includes('received response status=') &&
        respondingHostname(line.text) === PROVIDER_HOSTNAME,
    );

/** A Stop that landed while the call was in flight; an attempt the model outran is tried again. */
async function provenMidCallStop(user, label, options) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    setCounter(user, 'CHAT', 0);
    const outcome = await stopMidCall(user, label, options);
    if (outcome !== null) return outcome;
  }
  check(`${label}: a Stop reached a call still in flight`, false, 'the model outran every attempt');
  return undefined;
}

async function stopMidCall(user, label, { viaReplica } = {}) {
  const threadId = await mustThread(user, `stop ${label}`);
  const before = await money(user);
  const from = logLines.length;
  const run = await mustStart(user, threadId, LONG_PROMPT);
  const sent = await dispatched(from, run);
  if (!sent) {
    check(`${label}: the model call is in flight`, false, 'no dispatch log line seen');
    return;
  }
  // The replica route adds a process start of its own before the cancel arrives.
  await wait(viaReplica ? 100 : 600);
  const body = cancelBody(run);
  const pressed = Date.now();
  let stopped;
  let target = 'nginx';
  if (viaReplica) {
    target = replicas.find((replica) => replica !== sent.replica);
    stopped = stopOnReplica(target, user.token, run, body);
  } else {
    stopped = await stop(user.token, run, body);
  }
  // The model answered before the cancel arrived: nothing to abort, so this attempt proves nothing
  // about a mid-call Stop (the race check covers that order).
  if (stopped.status === 409 && terminals(run.runId).join(',') === 'run.completed') {
    console.log(`NOTE  ${label}: the model finished before Stop arrived, trying again`);
    return null;
  }
  const aborted = await waitForLog(from, `aborted stream run key=runtime-v2:${run.runId}`);
  await wait(SETTLE_MS + 2_000);
  const after = await money(user);
  const rows = runRows(user, run.runId);
  const [row] = rows;
  // Stop was accepted, but the replica's own log shows the provider's answer ahead of the abort: the
  // call was no longer in flight. That is the table's "after the answer arrived" row.
  if (aborted && answeredBeforeAbort(from, aborted)) {
    check(
      'stop as the answer settles: billed once on actual usage, run cancelled, no reply saved',
      stopped.status < 300 &&
        rows.length === 1 &&
        row.state === 'FINALIZED' &&
        row.output > 0 &&
        after.day - before.day === row.input + row.output &&
        closedOnce(holdEntries(row.reservationId)) &&
        openHolds(user) === 0 &&
        wallet(user).reserved === 0 &&
        before.balance - after.balance === row.cost &&
        terminals(run.runId).join(',') === 'run.cancelled' &&
        assistantMessages(threadId) === 0 &&
        ESCAPED_ERRORS.every((needle) => failureLines(from, needle).length === 0),
      `${label}: rows ${rows.length} in=${row?.input} out=${row?.output}, day +${after.day - before.day}, terminals ${terminals(run.runId).join(',')}, replies ${assistantMessages(threadId)}`,
    );
    return null;
  }
  check(
    `${label}: Stop is accepted`,
    stopped.status < 300,
    `status ${stopped.status} ${code(stopped)}, sent to ${target}, call held by ${sent.replica}`,
  );
  check(
    `${label}: the in-flight model call is aborted on the replica that holds it`,
    aborted !== undefined && aborted.replica === sent.replica,
    aborted
      ? `abort on ${aborted.replica} ${aborted.at - pressed} ms after Stop`
      : 'no abort log line',
  );
  check(
    `${label}: exactly one usage row, finalized on the prompt estimate with 0 output`,
    rows.length === 1 && row.state === 'FINALIZED' && row.input > 0 && row.output === 0,
    `rows=${rows.length} state=${row?.state} input=${row?.input} output=${row?.output} costMicroUsd=${row?.cost}`,
  );
  const dayDelta = after.day - before.day;
  const ledgerDelta = after.ledger.tokens - before.ledger.tokens;
  check(
    `${label}: the same tokens reach the quota and the ledger, once`,
    row !== undefined &&
      dayDelta === row.input &&
      ledgerDelta === row.input &&
      after.ledger.requests - before.ledger.requests === 1,
    `day +${dayDelta}, ledger +${ledgerDelta} in ${after.ledger.requests - before.ledger.requests} request, row ${row?.input}`,
  );
  const entries = row ? holdEntries(row.reservationId) : {};
  check(
    `${label}: the credit hold is closed once and nothing stays reserved`,
    row !== undefined &&
      closedOnce(entries) &&
      openHolds(user) === 0 &&
      wallet(user).reserved === 0 &&
      before.balance - after.balance === row.cost,
    `${holdText(entries)}, open holds ${openHolds(user)}, wallet reserved ${wallet(user).reserved}, charged ${before.balance - after.balance} = cost ${row?.cost}`,
  );
  check(
    `${label}: the run is cancelled once and no reply is saved`,
    terminals(run.runId).join(',') === 'run.cancelled' && assistantMessages(threadId) === 0,
    `terminals ${terminals(run.runId).join(',')}, assistant messages ${assistantMessages(threadId)}`,
  );
  const escaped = ESCAPED_ERRORS.flatMap((needle) => failureLines(from, needle));
  check(
    `${label}: nothing is logged as a failure`,
    escaped.length === 0,
    escaped.length === 0 ? 'no escaped error line' : escaped[0].text.slice(0, 220),
  );
  return { run, body, rows };
}

/** Sends the cancel straight to one replica, past nginx, over TLS verified against the local CA. */
function stopOnReplica(replica, token, run, body) {
  const script = `
    const https = require('node:https');
    let input = '';
    process.stdin.on('data', (c) => (input += c)).on('end', () => {
      const { token, path, body } = JSON.parse(input);
      const req = https.request(
        { host: '127.0.0.1', port: 4002, servername: 'chat-service', method: 'POST', path,
          ca: require('node:fs').readFileSync('/certs/rootCA.pem'),
          headers: { Host: 'chat-service', Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } },
        (res) => { let out = ''; res.on('data', (c) => (out += c)).on('end', () =>
          process.stdout.write(JSON.stringify({ status: res.statusCode, data: JSON.parse(out || 'null') }))); },
      );
      req.end(JSON.stringify(body));
    });`;
  const out = execFileSync('docker', ['exec', '-i', replica, 'node', '-e', script], {
    input: JSON.stringify({ token, path: `/api/v1${cancelPath(run)}`, body }),
    encoding: 'utf8',
  });
  const parsed = JSON.parse(out);
  return { status: parsed.status, data: parsed.data?.data ?? parsed.data };
}

async function grantWallet(user) {
  // A real wallet hold: this plan has no free requests, so every paid call holds money.
  const granted = await call(admin, 'POST', `/admin/credit/wallets/${user.id}/adjust`, {
    amountMicroUsd: WALLET_MICRO_USD,
    reason: 'shared meter live QA',
  });
  check(
    'stop setup: the throw-away user has wallet credit to hold',
    granted.status < 300,
    `adjust ${granted.status} ${code(granted)}, balance ${wallet(user).balance} microUSD`,
  );
}

async function checkStopAcrossReplicas(user) {
  if (replicas.length < 2) {
    skip(
      'stop across replicas: the Stop lands on a replica that does not hold the call',
      `only ${replicas.length} chat-service replica is running`,
    );
    return;
  }
  let proven = 0;
  for (let attempt = 0; attempt < 12 && proven < REPLICA_ROUNDS; attempt += 1) {
    setCounter(user, 'CHAT', 0);
    const label = `stop across replicas #${proven + 1}`;
    if ((await stopMidCall(user, label, { viaReplica: true })) !== null) proven += 1;
  }
  check(
    `stop across replicas: ${REPLICA_ROUNDS} mid-call Stops reached the other replica`,
    proven === REPLICA_ROUNDS,
    `${proven}/${REPLICA_ROUNDS}`,
  );
}

async function checkStop(user, stranger) {
  const first = await provenMidCallStop(user, 'stop mid-call');

  // Repeated Stop and a Stop under a new key.
  if (first) {
    const snapshot = await money(user);
    const replay = await stop(user.token, first.run, first.body);
    const again = await stop(user.token, first.run);
    await wait(SETTLE_MS);
    const later = await money(user);
    check(
      'stop again: the same command replays and a new one is refused, with no billing change',
      replay.status < 300 &&
        again.status === 409 &&
        JSON.stringify(later) === JSON.stringify(snapshot) &&
        terminals(first.run.runId).join(',') === 'run.cancelled',
      `replay ${replay.status}, new key ${again.status} ${code(again)}, rows ${later.rows}=${snapshot.rows}, day ${later.day}=${snapshot.day}`,
    );
  }

  // Five Stops at once on one running call.
  {
    const threadId = await mustThread(user, 'stop storm');
    const before = await money(user);
    const from = logLines.length;
    const run = await mustStart(user, threadId, LONG_PROMPT);
    await dispatched(from, run);
    await wait(400);
    const same = cancelBody(run);
    const storm = await Promise.all([
      stop(user.token, run, same),
      stop(user.token, run, same),
      stop(user.token, run),
      stop(user.token, run),
      stop(user.token, run),
    ]);
    await wait(SETTLE_MS + 2_000);
    const rows = runRows(user, run.runId);
    check(
      'stop storm: five parallel Stops make one cancel, one row and one settlement',
      rows.length === 1 &&
        rows[0].state === 'FINALIZED' &&
        closedOnce(holdEntries(rows[0].reservationId)) &&
        openHolds(user) === 0 &&
        wallet(user).reserved === 0 &&
        terminals(run.runId).join(',') === 'run.cancelled' &&
        ledgerTotals(user).requests - before.ledger.requests === 1 &&
        storm.every((res) => res.status < 300 || res.status === 409),
      `statuses ${storm.map((res) => res.status).join(',')}, rows ${rows.length}, ${rows[0] ? holdText(holdEntries(rows[0].reservationId)) : ''}`,
    );
  }

  // Stop before routing has delivered the run: nothing is held or sent.
  {
    const threadId = await mustThread(user, 'stop early');
    const before = await money(user);
    const from = logLines.length;
    const run = await mustStart(user, threadId, LONG_PROMPT);
    const stopped = await stop(user.token, run);
    await wait(SETTLE_MS * 2);
    const after = await money(user);
    const rows = runRows(user, run.runId);
    const sentLine = logLines
      .slice(from)
      .find((line) => line.text.includes(`stream run registered key=runtime-v2:${run.runId}`));
    const escaped = ESCAPED_ERRORS.flatMap((needle) => failureLines(from, needle));
    check(
      'stop at once: nothing is held, sent, billed or saved',
      stopped.status < 300 &&
        rows.every((row) => row.state === 'RELEASED') &&
        after.ledger.tokens === before.ledger.tokens &&
        after.day === before.day &&
        after.balance === before.balance &&
        openHolds(user) === 0 &&
        assistantMessages(threadId) === 0 &&
        terminals(run.runId).join(',') === 'run.cancelled',
      `stop ${stopped.status}, run rows ${rows.length} ${rows.map((row) => row.state).join(',')}, model call registered: ${sentLine !== undefined}`,
    );
    check(
      'stop at once: nothing is logged as a failure',
      escaped.length === 0,
      escaped.length === 0 ? 'no escaped error line' : escaped[0].text.slice(0, 220),
    );
  }

  // Only the owner may stop it.
  {
    const threadId = await mustThread(user, 'stop intruder');
    setCounter(stranger, 'CHAT', 0);
    const own = await mustThread(stranger, 'stranger thread');
    const from = logLines.length;
    const run = await mustStart(user, threadId, LONG_PROMPT);
    await dispatched(from, run);
    const attempts = {
      stranger: await stop(stranger.token, run),
      strangerOwnThread: await stop(stranger.token, run, cancelBody(run), own),
      admin: await stop(admin, run),
      anonymous: await stop(null, run),
    };
    await ended(run.runId);
    await wait(SETTLE_MS);
    const rows = runRows(user, run.runId);
    check(
      'stop by someone else: refused for another user (both threads), an administrator and no token',
      attempts.stranger.status === 404 &&
        [403, 404, 409].includes(attempts.strangerOwnThread.status) &&
        attempts.admin.status === 404 &&
        attempts.anonymous.status === 401,
      Object.entries(attempts)
        .map(([who, res]) => `${who} ${res.status} ${code(res)}`)
        .join('; '),
    );
    check(
      'stop by someone else: the run completes, with its reply, billed on real usage',
      terminals(run.runId).join(',') === 'run.completed' &&
        assistantMessages(threadId) === 1 &&
        rows.length >= 1 &&
        rows.every((row) => row.state === 'FINALIZED' && row.output > 0) &&
        failureLines(from, `aborted stream run key=runtime-v2:${run.runId}`).length === 0,
      `terminals ${terminals(run.runId).join(',')}, rows ${rows.length}, output ${rows.map((row) => row.output).join(',')}`,
    );

    // Stop after completion changes nothing.
    const snapshot = await money(user);
    const late = await stop(user.token, run);
    await wait(SETTLE_MS);
    const later = await money(user);
    check(
      'stop after completion: refused, the reply and the bill stay',
      late.status === 409 &&
        JSON.stringify(later) === JSON.stringify(snapshot) &&
        assistantMessages(threadId) === 1 &&
        terminals(run.runId).join(',') === 'run.completed',
      `status ${late.status} ${code(late)}, rows ${later.rows}=${snapshot.rows}, balance ${later.balance}=${snapshot.balance}`,
    );
  }

  await checkStopRace(user);
  await checkStopAcrossReplicas(user);
  await checkHeadlessStop(user);
}

/** Stop against completion, many times, aimed around the moment the answer lands. */
async function checkStopRace(user) {
  const outcomes = [];
  const problems = [];
  const from = logLines.length;
  for (let round = 0; round < RACE_ROUNDS; round += 1) {
    setCounter(user, 'CHAT', 0);
    const threadId = await mustThread(user, `race ${round}`);
    const before = await money(user);
    const roundFrom = logLines.length;
    const run = await mustStart(user, threadId, SHORT_PROMPT);
    const sent = await dispatched(roundFrom, run);
    // Before the answer, while it settles and is written (the flash model answers in about half a
    // second on this stack), and after the run ends.
    const delayMs = RACE_FROM_MS + round * RACE_STEP_MS;
    await wait(delayMs);
    const stopped = await stop(user.token, run);
    await ended(run.runId);
    await wait(SETTLE_MS);
    const after = await money(user);
    const rows = runRows(user, run.runId);
    const end = terminals(run.runId);
    const replies = assistantMessages(threadId);
    const billed = rows.filter((row) => row.state === 'FINALIZED');
    const billedTokens = billed.reduce((sum, row) => sum + row.input + row.output, 0);
    const bad = [];
    if (!sent) bad.push('never dispatched');
    if (end.length !== 1) bad.push(`terminals ${end.join(',')}`);
    if (rows.length !== 1) bad.push(`rows ${rows.length}`);
    if (rows.some((row) => row.state === 'RESERVED') || openHolds(user) !== 0)
      bad.push('open hold');
    if (billed.some((row) => !closedOnce(holdEntries(row.reservationId)))) bad.push('hold entries');
    if (wallet(user).reserved !== 0) bad.push('wallet reserved');
    if (after.day - before.day !== billedTokens)
      bad.push(`day ${after.day - before.day} != ${billedTokens}`);
    if (after.ledger.tokens - before.ledger.tokens !== billedTokens) bad.push('ledger');
    const cost = billed.reduce((sum, row) => sum + row.cost, 0);
    if (before.balance - after.balance !== cost)
      bad.push(`charged ${before.balance - after.balance} != ${cost}`);
    if (stopped.status < 300 && (end[0] !== 'run.cancelled' || replies !== 0)) {
      bad.push(`accepted Stop but ${end[0]} with ${replies} replies`);
    }
    if (stopped.status === 409 && (end[0] !== 'run.completed' || replies !== 1)) {
      bad.push(`refused Stop but ${end[0]} with ${replies} replies`);
    }
    if (stopped.status >= 300 && stopped.status !== 409) bad.push(`stop ${stopped.status}`);
    const output = rows[0]?.output ?? -1;
    outcomes.push(`${delayMs}ms:${stopped.status}/${end[0]?.slice(4)}/out=${output}`);
    if (bad.length > 0) problems.push(`#${round} ${bad.join('; ')}`);
  }
  console.log(`race outcomes: ${outcomes.join('  ')}`);
  check(
    `stop race x${RACE_ROUNDS}: one end, one row, one settlement and no stuck hold or double charge every time`,
    problems.length === 0,
    problems.length === 0 ? `${RACE_ROUNDS} rounds clean` : problems.join(' | '),
  );
  const escaped = failureLines(from, 'Failed to handle message.routed');
  check(
    'stop race: no run is logged as a failure',
    escaped.length === 0,
    escaped.length === 0 ? 'no escaped error line' : escaped[0].text.slice(0, 220),
  );
}

/** The real headless coding agent, stopped from outside while its model call is in flight. */
async function checkHeadlessStop(user) {
  if (!existsSync(HEADLESS)) {
    skip('headless agent run stopped mid-call', 'the coding agent CLI is not built');
    return;
  }
  setCounter(user, 'CHAT', 0);
  const threadId = await mustThread(user, 'headless stop');
  const scratch = mkdtempSync(join(tmpdir(), 'claw-shared-meter-m3-'));
  const workspace = join(scratch, 'workspace');
  mkdirSync(workspace, { recursive: true });
  const before = await money(user);
  const from = logLines.length;
  const child = spawn(
    process.execPath,
    [
      HEADLESS,
      '-p',
      LONG_PROMPT,
      '--provider',
      'GEMINI',
      '--model',
      MODEL,
      '--workspace',
      workspace,
      '--resume',
      threadId,
      '--allow-tools',
      'read',
      '--output-format',
      'json',
      '--max-turns',
      '2',
      '--auto-continue',
      '0',
      '--budget',
      'default',
    ],
    {
      cwd: workspace,
      windowsHide: true,
      env: {
        ...process.env,
        ADMIN_EMAIL: '',
        ADMIN_PASSWORD: '',
        NODE_EXTRA_CA_CERTS: resolve(ROOT, CA),
        CLAW_BACKEND_URL: BASE,
        CLAW_EMAIL: user.email,
        CLAW_PASSWORD: password,
        CLAW_TOKEN: '',
        CLAW_STATE_DIR: join(scratch, 'state'),
      },
    },
  );
  child.stdout.resume();
  child.stderr.resume();
  const exited = new Promise((done) => child.on('exit', (status) => done(status)));
  try {
    const registered = await waitForLog(from, 'stream run registered key=runtime-v2:', 1_200, 50);
    const runId = registered?.text.match(/runtime-v2:(run_[a-f0-9]+)/u)?.[1];
    if (!runId) {
      check('headless stop: the run reaches its model call', false, 'no register line');
      return;
    }
    await waitForLog(logLines.indexOf(registered), 'callCloudProvider: sending POST');
    await wait(600);
    const stateKey = `${JOURNAL_PREFIX}${runId}:state`;
    const run = { runId, generation: redis('HGET', stateKey, 'generation'), threadId };
    const stopped = await stop(user.token, run, {
      ...cancelBody(run),
      epochs: JSON.parse(redis('HGET', stateKey, 'epochs')),
    });
    const status = await Promise.race([exited, wait(90_000).then(() => 'still running')]);
    await wait(SETTLE_MS);
    const rows = runRows(user, runId);
    const after = await money(user);
    check(
      'headless stop: the real agent run ends when Stop is pressed mid-call',
      stopped.status < 300 &&
        status !== 'still running' &&
        terminals(runId).join(',') === 'run.cancelled',
      `stop ${stopped.status} ${code(stopped)}, headless exit ${status}, terminals ${terminals(runId).join(',')}`,
    );
    check(
      'headless stop: one usage row, hold closed, no reply, billed once',
      rows.length === 1 &&
        rows[0].state === 'FINALIZED' &&
        rows[0].output === 0 &&
        openHolds(user) === 0 &&
        wallet(user).reserved === 0 &&
        assistantMessages(threadId) === 0 &&
        after.ledger.tokens - before.ledger.tokens === rows[0].input,
      `rows ${rows.length} ${rows[0]?.state} in=${rows[0]?.input} out=${rows[0]?.output}, replies ${assistantMessages(threadId)}`,
    );
  } finally {
    child.kill();
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
}

// ── 2b. The web Stop on Ollama calls ────────────────────────────────────────

const ollamaCpu = () =>
  Number.parseFloat(
    execFileSync('docker', ['stats', '--no-stream', '--format', '{{.CPUPerc}}', 'claw-ollama'], {
      encoding: 'utf8',
    }),
  );
const containerLogsSince = (container, since) =>
  execFileSync(
    'docker',
    ['logs', '--since', since, container],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] },
  );
// What chat stores for any answer with no text, a stream stopped before its first word included.
const NO_TEXT_NOTICE = 'Warning: no visible final answer was produced for this reply.';
const storedAnswers = (threadId) =>
  rowsOf(
    'claw-pg-chat',
    `select position('${NO_TEXT_NOTICE}' in content) = 1, coalesce(output_tokens,0), coalesce(used_fallback,false)
     from chat_messages where thread_id='${safeId(threadId)}' and role='ASSISTANT';`,
  ).map(([noText, output, fallback]) => ({
    noText: noText === 't',
    output: Number(output),
    fallback: fallback === 't',
  }));

async function checkWebStopCall(user, { label, provider, model, requestLine }) {
  const threadId = await mustThread(user, `web stop ${label}`);
  const before = await money(user);
  const from = logLines.length;
  const sinceIso = new Date().toISOString();
  const sent = await send(user, threadId, {
    provider,
    model,
    content: 'Write a story of about 2500 words about a lighthouse keeper. Plain text only.',
  });
  if (sent.status >= 300 && code(sent) === 'MODEL_NOT_EXPOSED') {
    skip(`web Stop on ${label} through chat`, 'this stack exposes no such model, so no turn reaches it');
    return;
  }
  if (sent.status >= 300) {
    check(`web Stop on ${label}: the turn is accepted`, false, `${sent.status} ${code(sent)}`);
    return;
  }
  const dispatchedLine = await waitForLog(from, requestLine, 2_400, 25);
  if (!dispatchedLine) {
    check(`web Stop on ${label}: the model request leaves`, false, 'no request line in the log');
    return;
  }
  await wait(provider === 'local-ollama' ? 6_000 : 700);
  const busy = provider === 'local-ollama' ? ollamaCpu() : undefined;
  const stopAt = Date.now();
  const stopped = await call(user.token, 'POST', `/chat-messages/stream/${threadId}/cancel`);
  const aborted = await waitForLog(from, 'This operation was aborted', 200, 25);
  check(
    `web Stop on ${label}: the cancel answers cancelled:true and the model request is aborted`,
    stopped.data?.cancelled === true && Boolean(aborted),
    `cancel ${stopped.status} ${JSON.stringify(stopped.data)}, aborted after ${aborted ? aborted.at - stopAt : '-'} ms`,
  );
  const done = await poll(() => assistantMessages(threadId) >= 1, 80, 500);
  await wait(SETTLE_MS);
  const answers = storedAnswers(threadId);
  check(
    `web Stop on ${label}: one empty answer stored as stopped, no fallback model`,
    Boolean(done) &&
      answers.length === 1 &&
      answers[0]?.noText === true &&
      answers[0]?.output === 0 &&
      answers[0]?.fallback === false,
    JSON.stringify(answers),
  );
  const after = await money(user);
  const added = usageRows(user).slice(before.rows);
  const spent = after.day - before.day;
  check(
    `web Stop on ${label}: the prompt is counted once with no output, no hold stays open`,
    added.length <= 1 &&
      added.every((row) => row.output === 0) &&
      spent > 0 &&
      spent < 4_000 &&
      openHolds(user) === 0,
    `usage rows +${added.length} (${added.map((row) => `${row.state} in ${row.input} out ${row.output} cost ${row.cost}`).join('; ')}), day tokens +${spent}, open holds ${openHolds(user)}`,
  );
  if (provider === 'local-ollama') {
    const idle = ollamaCpu();
    const heard = containerLogsSince('claw-ollama-service', sinceIso).includes(
      'cancelled, the caller left',
    );
    check(
      `web Stop on ${label}: ollama-service cancels its own call and the runtime stops working`,
      heard && busy > 80 && idle < 40,
      `ollama-service logged the cancel: ${heard}; runtime CPU ${busy}% before Stop, ${idle}% after`,
    );
  }
  check(
    `web Stop on ${label}: a second Stop finds nothing running`,
    (await call(user.token, 'POST', `/chat-messages/stream/${threadId}/cancel`)).data?.cancelled ===
      false,
    'cancelled:false',
  );
}

/**
 * A throw-away user on a plan that allows every model: a cost-class plan refuses a hand-picked local model on a web
 * send, and the admin route cannot make such a plan. The existing plan is only assigned, never edited.
 */
async function openModelsUser() {
  const [[id] = []] = rowsOf(
    'claw-pg-auth',
    `select id from plans where model_access_mode='ALLOW_ALL' and slug not like 'qa-%' order by slug limit 1;`,
  );
  if (id === undefined) return undefined;
  const user = await createUser('localstop');
  await assign(user, safeId(id));
  return user;
}

async function checkWebStop(user, localUser) {
  if (localUser === undefined) {
    skip('web Stop on local Ollama', 'no plan allows every model on this stack');
  } else {
    await checkWebStopCall(localUser, {
      label: 'local Ollama',
      provider: 'local-ollama',
      model: LOCAL_MODEL,
      requestLine: '/api/v1/ollama/generate (timeout',
    });
  }
  await checkWebStopCall(user, {
    label: 'Ollama Cloud',
    provider: 'OLLAMA',
    model: CLOUD_OLLAMA_MODEL,
    requestLine: 'callCloudProvider: sending POST',
  });
}

const OLLAMA_RUNTIME = 'http://127.0.0.1:11434';
const LOAD_PROBE_MODEL = process.env.LIVE_QA_LOAD_PROBE_MODEL ?? 'qwen2.5-coder:0.5b';
const loadedModels = async () => {
  const res = await fetch(`${OLLAMA_RUNTIME}/api/ps`, { signal: AbortSignal.timeout(10_000) });
  return ((await res.json()).models ?? []).map((model) => model.name);
};
/** A request to ollama-service through the public edge that the caller abandons after `afterMs`. */
const generateAndLeave = async (user, body, afterMs, beforeLeaving) => {
  const caller = new AbortController();
  const answer = fetch(`${BASE}/ollama/generate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: caller.signal,
  }).then(
    (res) => `answered ${res.status}`,
    () => 'abandoned',
  );
  await wait(afterMs);
  const seen = beforeLeaving?.();
  caller.abort();
  return { outcome: await answer, seen };
};

/** ollama-service's half of Stop, with the real runtime: it cancels its own call, and a cold load still finishes. */
async function checkOllamaServiceCancel(user) {
  const since = new Date().toISOString();
  const long = await generateAndLeave(
    user,
    {
      model: LOCAL_MODEL,
      prompt: 'Write a story of about 2500 words about a lighthouse keeper.',
      stream: false,
      options: { num_predict: 1_500 },
    },
    12_000,
    ollamaCpu,
  );
  await wait(5_000);
  const idle = ollamaCpu();
  const heard = containerLogsSince('claw-ollama-service', since).includes(
    'generate: cancelled, the caller left',
  );
  check(
    'ollama-service: a caller that leaves cancels the runtime call, and the model stops working',
    long.outcome === 'abandoned' && heard && long.seen > 80 && idle < 40,
    `${long.outcome}; service logged the cancel: ${heard}; runtime CPU ${long.seen}% before leaving, ${idle}% 5 s after`,
  );

  await fetch(`${OLLAMA_RUNTIME}/api/generate`, {
    method: 'POST',
    body: JSON.stringify({ model: LOAD_PROBE_MODEL, keep_alive: 0 }),
    signal: AbortSignal.timeout(30_000),
  });
  const unloaded = await poll(
    async () => !(await loadedModels()).includes(LOAD_PROBE_MODEL),
    40,
    500,
  );
  const cold = await generateAndLeave(
    user,
    { model: LOAD_PROBE_MODEL, prompt: 'hi', stream: false, options: { num_predict: 4 } },
    500,
  );
  const loaded = await poll(
    async () => (await loadedModels()).includes(LOAD_PROBE_MODEL),
    60,
    500,
  );
  check(
    'ollama-service: a caller that leaves during a cold load does not stop the model loading',
    Boolean(unloaded) && cold.outcome === 'abandoned' && Boolean(loaded),
    `unloaded first: ${Boolean(unloaded)}; caller ${cold.outcome} after 500 ms; loaded afterwards: ${Boolean(loaded)}`,
  );
}

// ── 2c. A retried agent start ───────────────────────────────────────────────

async function checkStartReplay(user) {
  const threadId = await mustThread(user, 'start replay');
  const counted = () => ({ messages: counter(user, 'MESSAGE'), stored: storedUserMessages(user) });
  const before = counted();
  const body = startBody(threadId, SHORT_PROMPT);
  const first = await startRun(user, body);
  const retried = await startRun(user, body);
  check(
    'retried start: answers with the same run and message instead of 409',
    first.status < 300 &&
      retried.status < 300 &&
      retried.data?.runId === first.data?.runId &&
      retried.data?.messageId === first.data?.messageId &&
      retried.data?.replayed === true,
    `first ${first.status} replayed=${first.data?.replayed}, retry ${retried.status} ${code(retried)} replayed=${retried.data?.replayed}, same run ${retried.data?.runId === first.data?.runId}`,
  );
  if (first.data?.runId) await ended(first.data.runId);
  await wait(SETTLE_MS);
  const late = await startRun(user, body);
  const after = counted();
  check(
    'retried start: one message stored and counted after three attempts, also after the run ended',
    late.status < 300 &&
      late.data?.runId === first.data?.runId &&
      after.messages - before.messages === 1 &&
      after.stored - before.stored === 1,
    `late retry ${late.status} ${code(late)}, message counter +${after.messages - before.messages}, stored +${after.stored - before.stored}`,
  );
  // Same length, so auth's admission (which sees only the size) lets it through to the run journal.
  const changed = await startRun(user, { ...body, prompt: body.prompt.replace('PONG', 'PING') });
  const longer = await startRun(user, { ...body, prompt: `${body.prompt} Say it twice, please.` });
  check(
    'retried start: the same key with different input stays a conflict and counts nothing',
    changed.status === 409 &&
      code(changed) === 'RUNTIME_REPLAY_CONFLICT' &&
      longer.status === 409 &&
      JSON.stringify(counted()) === JSON.stringify(after),
    `same length ${changed.status} ${code(changed)}; longer ${longer.status} ${code(longer)}`,
  );
  const still = await startRun(user, body);
  check(
    'retried start: the refused attempts did not break the original replay',
    still.status < 300 && still.data?.runId === first.data?.runId,
    `${still.status} ${code(still)}`,
  );
}

// ── 3. web search and web fetch allowance ───────────────────────────────────

const setRule = (planId, feature, mode, limit) =>
  psql(
    'claw-pg-auth',
    `update plan_feature_rules set access_mode='${mode}', "limit"=${limit === null ? 'null' : Number(limit)}, "window"='DAY', updated_at=now()
     where plan_id='${safeId(planId)}' and feature='${feature}';`,
  );
const featureStates = (user, feature) =>
  Object.fromEntries(
    rowsOf(
      'claw-pg-auth',
      `select state, count(*) from feature_usage_records where user_id='${user.id}' and feature='${feature}' group by state;`,
    ).map(([state, count]) => [state, Number(count)]),
  );
const statesText = (states) =>
  Object.entries(states)
    .map(([state, count]) => `${state}x${count}`)
    .join(' ') || 'no records';
const clearFeature = (user) =>
  psql('claw-pg-auth', `delete from feature_usage_records where user_id='${user.id}';`);
const fetchPage = (user, url) =>
  call(user.token, 'POST', '/research/fetch', { url, refresh: true, timeoutMs: 20_000 });
const pageUrl = (n) => `https://example.com/?qa=${suffix}-${n}`;
const search = (user, providerId) =>
  call(user.token, 'POST', '/research/search', {
    query: 'lighthouse history',
    maxResults: 3,
    ...(providerId ? { providerId } : {}),
  });

async function checkSeededPlan(user, label) {
  const read = await fetchPage(user, pageUrl('seeded'));
  const found = await search(user, ollamaSearchProvider());
  const fetchStates = featureStates(user, 'WEB_FETCH');
  const searchStates = featureStates(user, 'WEB_SEARCH');
  check(
    `seeded ${label} plan: web fetch and web search work as before and are counted`,
    read.status === 200 &&
      found.status === 200 &&
      fetchStates.CONSUMED === 1 &&
      (searchStates.CONSUMED ?? 0) >= 1 &&
      !fetchStates.RESERVED &&
      !searchStates.RESERVED,
    `fetch ${read.status} ${code(read)} ${statesText(fetchStates)}; search ${found.status} ${code(found)} ${statesText(searchStates)}`,
  );
}

function ollamaSearchProvider() {
  return safeId(
    psql(
      'claw-pg-research',
      `select id from search_providers where kind='OLLAMA_WEB' and enabled order by priority desc limit 1;`,
    ),
  );
}

async function checkResearchLimits(user, planId) {
  const rules = rowsOf(
    'claw-pg-auth',
    `select feature, access_mode, coalesce("limit"::text,'none') from plan_feature_rules
     where plan_id='${planId}' and feature in ('WEB_SEARCH','WEB_FETCH') order by feature;`,
  );
  check(
    'a plan created through the admin API gets both uncapped research rules',
    rules.length === 2 && rules.every(([, mode, limit]) => mode === 'ENABLED' && limit === 'none'),
    rules.map((rule) => rule.join(':')).join(' '),
  );

  // WEB_FETCH LIMITED 2: a failed call is not consumed.
  setRule(planId, 'WEB_FETCH', 'LIMITED', 2);
  const one = await fetchPage(user, pageUrl(1));
  const failed = await fetchPage(user, `https://expired.badssl.com/?qa=${suffix}`);
  const midway = featureStates(user, 'WEB_FETCH');
  check(
    'WEB_FETCH limit: a failed fetch gives its unit back',
    one.status === 200 && failed.status >= 400 && midway.CONSUMED === 1 && midway.RELEASED === 1,
    `ok ${one.status}, failed ${failed.status} ${code(failed)}, ${statesText(midway)}`,
  );
  const two = await fetchPage(user, pageUrl(2));
  const jobsBefore = scalar(
    'claw-pg-research',
    `select count(*) from fetch_jobs where "userId"='${user.id}' and status='COMPLETED';`,
  );
  const three = await fetchPage(user, pageUrl(3));
  const end = featureStates(user, 'WEB_FETCH');
  const jobsAfter = scalar(
    'claw-pg-research',
    `select count(*) from fetch_jobs where "userId"='${user.id}' and status='COMPLETED';`,
  );
  check(
    'WEB_FETCH limit: refuses after the limit with PLAN_FEATURE_DISABLED and fetches nothing',
    two.status === 200 &&
      three.status === 403 &&
      code(three) === 'PLAN_FEATURE_DISABLED' &&
      end.CONSUMED === 2 &&
      !end.RESERVED &&
      jobsAfter === jobsBefore,
    `second ${two.status}, third ${three.status} ${code(three)}, ${statesText(end)}, delivered pages +${jobsAfter - jobsBefore}`,
  );

  // Concurrency never passes the limit.
  for (let round = 1; round <= 2; round += 1) {
    clearFeature(user);
    setRule(planId, 'WEB_FETCH', 'LIMITED', 3);
    const started = Date.now();
    const burst = await Promise.all(
      Array.from({ length: 12 }, (_, n) => fetchPage(user, pageUrl(`burst-${round}-${n}`))),
    );
    await wait(1_500);
    const states = featureStates(user, 'WEB_FETCH');
    const passed = burst.filter((res) => res.status === 200).length;
    check(
      `WEB_FETCH limit: 12 parallel fetches never pass a limit of 3 (round ${round})`,
      passed <= 3 &&
        passed >= 1 &&
        (states.CONSUMED ?? 0) === passed &&
        !states.RESERVED &&
        burst.every((res) => res.status === 200 || res.status === 403),
      `delivered ${passed}, statuses ${burst.map((res) => res.status).join(',')}, ${statesText(states)}, ${Date.now() - started} ms`,
    );
  }

  clearFeature(user);
  setRule(planId, 'WEB_FETCH', 'DISABLED', null);
  const disabled = await fetchPage(user, pageUrl('disabled'));
  check(
    'WEB_FETCH disabled: refused, nothing recorded',
    disabled.status === 403 &&
      code(disabled) === 'PLAN_FEATURE_DISABLED' &&
      Object.keys(featureStates(user, 'WEB_FETCH')).length === 0,
    `${disabled.status} ${code(disabled)}`,
  );
  setRule(planId, 'WEB_FETCH', 'ENABLED', null);

  // WEB_SEARCH. A limit counts provider calls.
  const providerId = ollamaSearchProvider();
  const broken = await call(admin, 'POST', '/research/search-providers', {
    kind: 'OLLAMA_WEB',
    name: `qa-broken-${suffix}`,
    baseUrl: `https://qa-broken-${suffix}.invalid`,
    enabled: true,
    priority: 0,
    timeoutMs: 3_000,
  });
  clearFeature(user);
  setRule(planId, 'WEB_SEARCH', 'LIMITED', 1);
  if (broken.status >= 300) {
    skip(
      'WEB_SEARCH limit: a failed search is not consumed',
      `no broken provider: ${broken.status} ${code(broken)}`,
    );
  } else {
    providerIds.push(safeId(broken.data.id));
    const failedSearch = await search(user, broken.data.id);
    await wait(1_000);
    const states = featureStates(user, 'WEB_SEARCH');
    check(
      'WEB_SEARCH limit: a failed search is not consumed',
      !states.CONSUMED && !states.RESERVED && (failedSearch.data?.results?.length ?? 0) === 0,
      `status ${failedSearch.status} ${code(failedSearch)}, ${statesText(states)}`,
    );
  }
  const first = await search(user, providerId);
  const second = await search(user, providerId);
  const states = featureStates(user, 'WEB_SEARCH');
  check(
    'WEB_SEARCH limit: refuses after the limit with PLAN_FEATURE_DISABLED',
    first.status === 200 &&
      second.status === 403 &&
      code(second) === 'PLAN_FEATURE_DISABLED' &&
      states.CONSUMED === 1 &&
      !states.RESERVED,
    `first ${first.status} ${code(first)} results ${first.data?.results?.length}, second ${second.status} ${code(second)}, ${statesText(states)}`,
  );

  clearFeature(user);
  setRule(planId, 'WEB_SEARCH', 'LIMITED', 2);
  const burst = await Promise.all(Array.from({ length: 8 }, () => search(user, providerId)));
  await wait(1_500);
  const burstStates = featureStates(user, 'WEB_SEARCH');
  const delivered = burst.filter((res) => res.status === 200 && res.data?.results?.length > 0);
  check(
    'WEB_SEARCH limit: 8 parallel searches never pass a limit of 2',
    delivered.length <= 2 && (burstStates.CONSUMED ?? 0) <= 2 && !burstStates.RESERVED,
    `delivered ${delivered.length}, statuses ${burst.map((res) => res.status).join(',')}, ${statesText(burstStates)}`,
  );

  // The same refusal inside a chat turn: the answer still arrives.
  clearFeature(user);
  setRule(planId, 'WEB_SEARCH', 'DISABLED', null);
  const refusedSearch = await search(user, providerId);
  check(
    'WEB_SEARCH disabled: refused, nothing recorded',
    refusedSearch.status === 403 &&
      code(refusedSearch) === 'PLAN_FEATURE_DISABLED' &&
      Object.keys(featureStates(user, 'WEB_SEARCH')).length === 0,
    `${refusedSearch.status} ${code(refusedSearch)}`,
  );
  setCounter(user, 'CHAT', 0);
  const threadId = await mustThread(user, 'search disabled chat');
  const askedAt = new Date().toISOString();
  const turn = await send(user, threadId, {
    content: 'Search the web for the tallest lighthouse, then answer in one short sentence.',
    researchMode: 'SEARCH',
  });
  const replied = await answered(threadId, 1);
  const meta = psql(
    'claw-pg-chat',
    `select coalesce(provider,'?') || ' ' || left(regexp_replace(content, E'\\\\s+', ' ', 'g'), 160)
     from chat_messages where thread_id='${threadId}' and role='ASSISTANT' order by created_at desc limit 1;`,
  );
  const refusalLines = execFileSync(
    'docker',
    ['logs', '--since', askedAt, 'claw-research-service'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
    .split(/\r?\n/u)
    .filter((line) => line.includes(`refused user=${user.id} feature=WEB_SEARCH`)).length;
  check(
    'chat with research while web search is disabled: research is refused and the turn still ends with an answer',
    turn.status === 201 &&
      Boolean(replied) &&
      refusalLines > 0 &&
      !featureStates(user, 'WEB_SEARCH').CONSUMED,
    `send ${turn.status} ${code(turn)}, refusals logged ${refusalLines}, reply: ${meta}`,
  );
  setRule(planId, 'WEB_SEARCH', 'ENABLED', null);

  const spoofed = await call(user.token, 'POST', '/internal/quota/features/reserve', {
    userId: users[0].id,
    feature: 'WEB_FETCH',
    requestId: 'qa-edge',
  });
  const spoofedSettle = await call(user.token, 'POST', '/internal/research/fetch', {
    userId: users[0].id,
    url: pageUrl('internal'),
  });
  const anonymous = await call(null, 'POST', '/research/fetch', { url: pageUrl('anon') });
  check(
    'abuse: the edge routes neither the internal reserve nor the internal fetch, and no token is 401',
    spoofed.status === 404 && spoofedSettle.status === 404 && anonymous.status === 401,
    `reserve ${spoofed.status}, internal fetch ${spoofedSettle.status}, anonymous ${anonymous.status}`,
  );
}

// ── 4. cost-class picks and Compare on AUTO research ────────────────────────

async function checkAccess(freeUser, blocked) {
  const local = { provider: 'local-ollama', model: LOCAL_MODEL };
  const pick = (user) =>
    call(user.token, 'POST', '/chat-messages/model-access', { models: [local] });
  const offered = await pick(freeUser);
  const entry = (offered.data?.models ?? offered.data ?? [])[0];
  check(
    'local model on a cost-class plan: the picker does not offer a pick the send would refuse',
    entry?.allowed === false,
    JSON.stringify(entry),
  );
  const deniedThread = await mustThread(blocked, 'local pick refused');
  const refused = await send(blocked, deniedThread, local);
  check(
    'local model on a plan without the FREE class: still refused',
    refused.status === 403 && code(refused) === 'MODEL_NOT_ALLOWED_FOR_PLAN',
    `${refused.status} ${code(refused)}`,
  );

  const counts = () => ({
    search: scalar(
      'claw-pg-research',
      `select count(*) from search_runs where "userId"='${blocked.id}';`,
    ),
    fetch: scalar(
      'claw-pg-research',
      `select count(*) from fetch_jobs where "userId"='${blocked.id}';`,
    ),
    runs: scalar(
      'claw-pg-research',
      `select count(*) from research_runs where "userId"='${blocked.id}';`,
    ),
  });
  const compare = (researchMode) =>
    call(blocked.token, 'POST', '/chat-messages/parallel', {
      content: 'Search the latest news about lighthouses and answer in one short sentence.',
      models: [
        { provider: 'GEMINI', model: MODEL },
        { provider: 'GEMINI', model: SECOND_MODEL },
      ],
      researchMode,
    });
  const before = counts();
  const auto = await compare('AUTO');
  const autoThread = auto.data?.threadId;
  const lanes = autoThread
    ? await poll(() => assistantMessages(autoThread) >= 1, 180, 1_000)
    : false;
  await wait(SETTLE_MS);
  const after = counts();
  check(
    'Compare on AUTO research without research access: runs, and no research happens',
    auto.status < 300 && Boolean(lanes) && JSON.stringify(before) === JSON.stringify(after),
    `status ${auto.status} ${code(auto)}, answers ${autoThread ? assistantMessages(autoThread) : 0}, research rows ${JSON.stringify(after)}`,
  );
  const threadsBefore = threadIds(blocked).length;
  const messagesBefore = counter(blocked, 'MESSAGE');
  const explicit = await compare('SEARCH');
  check(
    'Compare with explicit research without access: still refused before anything runs',
    explicit.status === 403 &&
      code(explicit) === 'PLAN_FEATURE_DISABLED' &&
      threadIds(blocked).length === threadsBefore &&
      counter(blocked, 'MESSAGE') === messagesBefore &&
      JSON.stringify(counts()) === JSON.stringify(after),
    `status ${explicit.status} ${code(explicit)}`,
  );
}

// ── run and clean up ────────────────────────────────────────────────────────

const anyModels = {
  models: [],
  modelAccessMode: 'ALLOW_COST_CLASSES',
  allowedCostClasses: ['FREE', 'CHEAP', 'STANDARD'],
};

try {
  console.log(`chat-service replicas: ${replicas.join(', ')}`);
  const free = await createUser('free');
  const limited = await createUser('limits');
  const worker = await createUser('worker');
  const blocked = await createUser('blocked');
  const freeAllowance = {
    creditConnectorFreeRequestsPerMonth: 200,
    creditConnectorFreeBudgetMicroUsd: 200_000,
    creditConnectorFreeMaxModelOutputMicroUsd: 5_000_000,
  };
  const limitsPlan = await createPlan(
    'limits',
    { maxChatsPerDay: 4, maxMessagesPerDay: 3, ...freeAllowance },
    anyModels,
  );
  // No free requests: every paid call of this plan takes a real wallet hold.
  const workerPlan = await createPlan(
    'worker',
    { maxChatsPerDay: 100, maxMessagesPerDay: 200, creditConnectorFreeRequestsPerMonth: 0 },
    anyModels,
  );
  const blockedPlan = await createPlan(
    'blocked',
    { maxChatsPerDay: 20, maxMessagesPerDay: 20, allowResearchMode: false, ...freeAllowance },
    {
      models: [],
      modelAccessMode: 'ALLOW_COST_CLASSES',
      allowedCostClasses: ['CHEAP', 'STANDARD'],
    },
  );
  await assign(limited, limitsPlan);
  await assign(worker, workerPlan);
  await assign(blocked, blockedPlan);

  if (SECTIONS.has('limits')) await checkDailyLimits(limited);
  if (SECTIONS.has('stop') || SECTIONS.has('replicas') || SECTIONS.has('webstop')) {
    await grantWallet(worker);
  }
  if (SECTIONS.has('stop')) await checkStop(worker, limited);
  else if (SECTIONS.has('replicas')) await checkStopAcrossReplicas(worker);
  if (SECTIONS.has('webstop')) {
    await checkWebStop(worker, await openModelsUser());
    await checkOllamaServiceCancel(worker);
  }
  if (SECTIONS.has('replay')) await checkStartReplay(worker);
  if (SECTIONS.has('research')) {
    await checkSeededPlan(free, 'Free');
    // A paid seeded plan, granted to a throw-away user. The plan itself is not edited.
    const paid = await createUser('paid');
    await assign(paid, psqlPlanId('pro'));
    await checkSeededPlan(paid, 'Pro');
    await checkResearchLimits(worker, workerPlan);
  }
  if (SECTIONS.has('access')) await checkAccess(free, blocked);

  const spent = users.flatMap((user) => usageRows(user)).reduce((sum, row) => sum + row.cost, 0);
  console.log(`settled provider cost of this run: $${(spent / 1_000_000).toFixed(6)}`);
  const stuck = users.reduce((sum, user) => sum + openHolds(user), 0);
  check('at the end no hold of any QA user stays open', stuck === 0, `open holds ${stuck}`);
} finally {
  await wait(SETTLE_MS);
  for (const id of providerIds) {
    const removed = await call(admin, 'DELETE', `/research/search-providers/${id}`);
    if (removed.status >= 300)
      psql('claw-pg-research', `delete from search_providers where id='${id}';`);
  }
  let deleted = 0;
  for (const user of users) {
    try {
      if ((await call(user.token, 'GET', '/auth/me/entitlements')).status === 401) {
        await signIn(user);
      }
      await deleteAllThreads(user);
      await call(user.token, 'DELETE', '/users/me', { currentPassword: password });
    } catch (error) {
      console.log(`cleanup ${user.label}: ${String(error.message).slice(0, 200)}`);
    }
    const gone = scalar('claw-pg-auth', `select count(*) from users where id='${user.id}';`) === 0;
    if (gone) deleted += 1;
    psql('claw-pg-chat', `delete from chat_daily_usage where user_id='${user.id}';`);
    psql('claw-pg-auth', `delete from feature_usage_records where user_id='${user.id}';`);
    for (const table of ['search_runs', 'fetch_jobs', 'research_runs']) {
      psql('claw-pg-research', `delete from ${table} where "userId"='${user.id}';`);
    }
    const quotaKeys = redis('--scan', '--pattern', `quota:${user.id}*`);
    for (const key of quotaKeys ? quotaKeys.split('\n') : []) redis('DEL', key);
  }
  check(
    'cleanup: every throw-away user is deleted',
    deleted === users.length,
    `${deleted}/${users.length}`,
  );
  let plansLeft = 0;
  for (const id of plans) {
    try {
      psql(
        'claw-pg-auth',
        `delete from user_plan_assignments where plan_id='${id}'; delete from plans where id='${id}';`,
      );
    } catch (error) {
      console.log(`plan ${id} not removed: ${String(error.message).slice(0, 200)}`);
    }
    plansLeft += scalar('claw-pg-auth', `select count(*) from plans where id='${id}';`);
  }
  check(
    'cleanup: every throw-away plan is removed',
    plansLeft === 0,
    `left ${plansLeft} of ${plans.length}`,
  );
  for (const child of followers) child.kill();
}

const failed = results.filter((result) => !result.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed, ${skipped.length} skipped`,
);
process.exit(failed.length === 0 ? 0 : 1);
