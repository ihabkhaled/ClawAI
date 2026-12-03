#!/usr/bin/env node
// Acceptance test of the shared meter (docs/implementation/shared-meter-plan.md, batches M1 and M2): the
// web app and the coding agent spend ONE allowance and are refused by ONE set of limits (M1), and every
// app is told apart in presence, usage rows, audit and the admin views (M2). Local dev stack only.
// It creates a throw-away Free user, sends from the web and runs the real headless coding agent, edits
// only that user's counters (and restores them), then deletes the user. A few tiny Gemini calls.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-shared-meter.mjs
// Needs: `apps/claw-coding-agent/dist/headless.mjs` (built) and the dev containers running current code.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');
const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (new URL(BASE).hostname !== 'claw.local') throw new Error('local dev stack only');
const HEADLESS = join(ROOT, 'apps/claw-coding-agent/dist/headless.mjs');
const CA = process.env.NODE_EXTRA_CA_CERTS ?? join(ROOT, 'certs/rootCA.pem');
const MODEL = process.env.LIVE_QA_MODEL ?? 'gemini-2.5-flash-lite';
const JOURNAL_PREFIX = 'chat:runtime:v2:{runtime-v2}:run:';
// Far above any local plan limit: "this window is used up".
const USED_UP = '900000000';
const POLL_TRIES = 60;
const POLL_MS = 1_500;
const SETTLE_MS = 4_000;
if (!existsSync(HEADLESS)) throw new Error(`build the coding agent first: ${HEADLESS} is missing`);

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
};
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const poll = async (probe) => {
  for (let attempt = 0; attempt < POLL_TRIES; attempt += 1) {
    const value = await probe();
    if (value) return value;
    await wait(POLL_MS);
  }
  return undefined;
};

const call = async (token, method, path, body, extraHeaders = {}) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...extraHeaders,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data: data?.data ?? data };
};

const psql = (container, query) =>
  execFileSync(
    'docker',
    ['exec', '-i', container, 'sh', '-c', 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|"'],
    { input: query, encoding: 'utf8' },
  ).trim();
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

// ── throw-away users ────────────────────────────────────────────────────────

const adminLogin = await call(null, 'POST', '/auth/login', {
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});
const admin = adminLogin.data?.tokens?.accessToken;
if (!admin) throw new Error(`admin login failed ${adminLogin.status}`);

const suffix = randomBytes(4).toString('hex');
const initialPassword = `Qa-${randomBytes(12).toString('base64url')}9a!`;
const password = `Qa-${randomBytes(12).toString('base64url')}9a!`;
const email = `qa-shared-meter-${suffix}@claw.local`;
const created = await call(admin, 'POST', '/users', {
  email,
  username: `qa_meter_${suffix}`,
  password: initialPassword,
});
if (created.status >= 300) throw new Error(`create user failed ${created.status}`);
const userId = created.data.id;
if (!/^[a-z0-9_-]{8,64}$/iu.test(userId)) throw new Error('unexpected user id');
console.log(`throw-away user ${userId}`);
// The web app names itself at sign-in.
const login = async (secret = password) => {
  const res = await call(null, 'POST', '/auth/login', {
    email,
    password: secret,
    clientKind: 'WEB',
  });
  if (res.status >= 300) throw new Error(`user login failed ${res.status}`);
  return res.data.tokens.accessToken;
};
// An admin-made account must change its password before anything else answers it (ADR-265).
const changed = await call(await login(initialPassword), 'PATCH', '/users/me/password', {
  currentPassword: initialPassword,
  newPassword: password,
});
if (changed.status >= 300) throw new Error(`password change failed ${changed.status}`);
let token = await login();

// ── what every meter says ───────────────────────────────────────────────────

const quotaKeys = () => {
  const found = redis('--scan', '--pattern', `quota:${userId}*`);
  return found ? found.split('\n') : [];
};
const counterKey = (window) => {
  const keys = quotaKeys();
  if (window === 'week') return keys.find((key) => key.includes(':week:'));
  if (window === 'month') return keys.find((key) => key.includes(':month:'));
  return keys.find((key) => /:\d{4}-\d{2}-\d{2}$/u.test(key));
};

const entitlements = async () => {
  const res = await call(token, 'GET', '/auth/me/entitlements');
  if (res.status >= 300) throw new Error(`entitlements ${res.status}`);
  return res.data;
};

/** Counted usage rows. A router's own metered call has no workflow and moves no token quota. */
const usageRows = () => {
  const raw = psql(
    'claw-pg-auth',
    `select id, coalesce(workflow,''), (request_id = reservation_id), (is_payg or is_free_allowance),
       raw_input_tokens + raw_cached_tokens + raw_cache_write_tokens + raw_output_tokens + raw_reasoning_tokens,
       coalesce(actual_cost_micro_usd, estimated_cost_micro_usd, 0), state
     from weighted_usage_records where user_id='${userId}' and state <> 'RELEASED' order by created_at;`,
  );
  return (raw ? raw.split('\n') : []).map((line) => {
    const [id, workflow, mirror, metered, tokens, cost, state] = line.split('|');
    return {
      id,
      workflow,
      mirror: mirror === 't',
      metered: metered === 't',
      tokens: Number(tokens),
      costMicroUsd: Number(cost),
      state,
    };
  });
};
const isRouterRow = (row) => row.workflow === '' && !row.mirror;

const ledger = () => {
  const [tokens, requests] = psql(
    'claw-pg-auth',
    `select coalesce(sum(total_tokens),0), coalesce(sum(request_count),0) from token_usage_ledger where user_id='${userId}';`,
  ).split('|');
  return { tokens: Number(tokens), requests: Number(requests) };
};

const userMessages = () =>
  Number(
    psql(
      'claw-pg-chat',
      `select count(*) from chat_messages m join chat_threads t on t.id = m.thread_id
       where t.user_id='${userId}' and m.role='USER' and m.created_at >= date_trunc('day', now() at time zone 'utc');`,
    ),
  );

/** What the daily message limit reads since M3b: a counter, never the stored rows. */
const MESSAGE_COUNTER = `from chat_daily_usage where user_id='${userId}' and kind='MESSAGE'
  and day = to_char(now() at time zone 'utc', 'YYYY-MM-DD')`;
const countedMessages = () =>
  Number(psql('claw-pg-chat', `select coalesce(sum(used),0) ${MESSAGE_COUNTER};`));
const setCountedMessages = (used) =>
  psql(
    'claw-pg-chat',
    `update chat_daily_usage set used=${Number(used)} where user_id='${userId}' and kind='MESSAGE'
     and day = to_char(now() at time zone 'utc', 'YYYY-MM-DD');`,
  );

const answerTokens = () =>
  Number(
    psql(
      'claw-pg-chat',
      `select coalesce(sum(coalesce(m.input_tokens,0) + coalesce(m.output_tokens,0)),0)
       from chat_messages m join chat_threads t on t.id = m.thread_id
       where t.user_id='${userId}' and m.role='ASSISTANT';`,
    ),
  );

const snapshot = async () => {
  const quota = (await entitlements()).quota;
  const used = (window) => quota.windows.find((entry) => entry.window === window)?.used ?? -1;
  return {
    day: used('DAY'),
    week: used('WEEK'),
    month: used('MONTH'),
    ledger: ledger(),
    rows: usageRows(),
    messages: userMessages(),
    counted: countedMessages(),
    answerTokens: answerTokens(),
  };
};

/** Waits until a new call is recorded, then lets any late second write land. */
const settled = async (before) => {
  await poll(() => ledger().requests > before.ledger.requests);
  await wait(SETTLE_MS);
  return snapshot();
};

const exactMeter = (label, before, after) => {
  const delta = {
    day: after.day - before.day,
    week: after.week - before.week,
    month: after.month - before.month,
    ledger: after.ledger.tokens - before.ledger.tokens,
  };
  const known = new Set(before.rows.map((row) => row.id));
  const fresh = after.rows.filter((row) => !known.has(row.id) && !isRouterRow(row));
  const rowTokens = fresh.reduce((sum, row) => sum + row.tokens, 0);
  const calls = after.ledger.requests - before.ledger.requests;
  const answered = after.answerTokens - before.answerTokens;
  check(
    `${label}: day, week, month and ledger move by the same tokens`,
    delta.ledger > 0 &&
      delta.day === delta.ledger &&
      delta.week === delta.ledger &&
      delta.month === delta.ledger,
    `day=${delta.day} week=${delta.week} month=${delta.month} ledger=${delta.ledger}`,
  );
  check(
    `${label}: those are the real tokens of the calls`,
    rowTokens === delta.day && (calls !== 1 || answered === delta.day),
    `usage rows=${rowTokens} stored answer=${answered} day=${delta.day} calls=${calls}`,
  );
  check(
    `${label}: one usage row per call`,
    calls > 0 && fresh.length === calls && fresh.every((row) => !(row.metered && row.mirror)),
    `calls=${calls} rows=${fresh.length} metered=${fresh.filter((row) => row.metered).length} attribution-only=${fresh.filter((row) => row.mirror).length} workflows=${[...new Set(fresh.map((row) => row.workflow || '(none)'))].join(',')}`,
  );
  check(
    `${label}: every metered row is settled`,
    fresh.every((row) => row.state === 'FINALIZED'),
    fresh.map((row) => row.state).join(',') || 'no rows',
  );
  check(
    `${label}: counts one daily message`,
    after.messages - before.messages === 1 && after.counted - before.counted === 1,
    `stored +${after.messages - before.messages}, counter +${after.counted - before.counted}`,
  );
};

// ── the two clients ─────────────────────────────────────────────────────────

// Free allows only a few new chats a day, so each client keeps one thread.
const threads = new Map();
const thread = async (purpose) => {
  const known = threads.get(purpose);
  if (known) return known;
  const res = await call(token, 'POST', '/chat-threads', {
    title: `shared meter ${purpose}`,
    useMemory: false,
  });
  if (res.status >= 300) throw new Error(`create thread ${res.status} ${res.data?.code ?? ''}`);
  if (!/^[a-z0-9_-]{8,64}$/iu.test(res.data.id)) throw new Error('unexpected thread id');
  threads.set(purpose, res.data.id);
  return res.data.id;
};

const webSend = async () =>
  call(token, 'POST', '/chat-messages', {
    threadId: await thread('web'),
    content: 'Reply with the single word PONG.',
    routingMode: 'MANUAL_MODEL',
    provider: 'GEMINI',
    model: MODEL,
  });

const scratch = mkdtempSync(join(tmpdir(), 'claw-shared-meter-'));
const workspace = join(scratch, 'workspace');
mkdirSync(workspace, { recursive: true });

const redact = (text) =>
  text
    .replaceAll(password, '[password]')
    .replaceAll(/eyJ[\w-]+\.[\w-]+\.[\w-]+/gu, '[token]')
    .replaceAll(/\s+/gu, ' ');

const ONE_ANSWER = 'Reply with the single word PONG. Do not use any tool.';
const READ_A_FILE =
  'Use the file read tool to read note.txt in the workspace, then reply with the word in it.';

const agentRun = async (provider = 'GEMINI', model = MODEL, prompt = ONE_ANSWER, turns = '2') => {
  const threadId = await thread('agent');
  const run = spawnSync(
    process.execPath,
    [
      HEADLESS,
      '-p',
      prompt,
      '--provider',
      provider,
      '--model',
      model,
      '--workspace',
      workspace,
      '--resume',
      threadId,
      '--allow-tools',
      'read',
      '--output-format',
      'json',
      '--max-turns',
      turns,
      '--auto-continue',
      '0',
      '--budget',
      'default',
    ],
    {
      cwd: workspace,
      encoding: 'utf8',
      timeout: 240_000,
      windowsHide: true,
      env: {
        ...process.env,
        ADMIN_EMAIL: '',
        ADMIN_PASSWORD: '',
        NODE_EXTRA_CA_CERTS: resolve(ROOT, CA),
        CLAW_BACKEND_URL: BASE,
        CLAW_EMAIL: email,
        CLAW_PASSWORD: password,
        CLAW_TOKEN: '',
        CLAW_STATE_DIR: join(scratch, 'state'),
      },
    },
  );
  return { exit: run.status, output: redact(`${run.stdout ?? ''} ${run.stderr ?? ''}`) };
};

/** The newest agent run of this user, and how its journal ended. */
const newestRun = () => {
  const runId = psql(
    'claw-pg-chat',
    `select m.metadata->'runtimeV2'->>'runId' from chat_messages m join chat_threads t on t.id = m.thread_id
     where t.user_id='${userId}' and m.role='USER' and m.metadata->'runtimeV2' is not null
     order by m.created_at desc limit 1;`,
  );
  if (!/^run_[a-f0-9]{16,64}$/u.test(runId)) return { runId: null, terminal: null };
  const raw = redis('ZRANGE', `${JOURNAL_PREFIX}${runId}:events`, '0', '-1');
  const events = raw
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line));
  const terminal = events.find((event) =>
    ['run.completed', 'run.failed', 'run.paused', 'run.cancelled'].includes(event.type),
  );
  return { runId, terminal: terminal ?? null };
};
const describeTerminal = (run) =>
  run.terminal === null
    ? 'no terminal event'
    : `${run.terminal.type} ${run.terminal.payload?.reason?.code ?? ''}`.trim();

/** The Runtime V2 start route itself: what the client receives at the start. */
const startRoute = async (provider = 'GEMINI', model = MODEL, options = {}) => {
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
  const id = randomBytes(8).toString('hex');
  const bearer = options.token === undefined ? token : options.token;
  const body = {
    schemaVersion: '2.0',
    threadId: options.threadId ?? (await thread('start route')),
    clientRequestId: `qa_request_${id}`,
    idempotencyKey: `qa_idempotency_${id}`,
    prompt: 'Reply with the single word PONG.',
    manifestHash: `sha256:${'a'.repeat(64)}`,
    toolCatalogHash: `sha256:${createHash('sha256').update(JSON.stringify(toolDefinitions)).digest('hex')}`,
    toolDefinitions,
    provider,
    model,
    epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
    budget: {
      maxModelTurns: 2,
      maxToolCalls: 2,
      maxToolRounds: 1,
      maxRepairAttempts: 1,
      maxRuntimeMs: 60_000,
      maxOutputBytes: 65_536,
      maxToolResultBytes: 32_768,
    },
  };
  return call(bearer, 'POST', '/chat-messages/runtime/runs', body, options.headers);
};

const unchanged = (label, before, after) => {
  const known = new Set(before.rows.map((row) => row.id));
  const fresh = after.rows.filter((row) => !known.has(row.id) && !isRouterRow(row));
  check(
    `${label}: nothing is spent`,
    after.ledger.tokens === before.ledger.tokens && fresh.length === 0,
    `ledger +${after.ledger.tokens - before.ledger.tokens}, new rows ${fresh.length}`,
  );
};

// ── M2: which app ───────────────────────────────────────────────────────────

const mongo = (script) =>
  JSON.parse(
    execFileSync(
      'docker',
      [
        'exec',
        'claw-mongodb',
        'sh',
        '-c',
        'mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin claw_audit --eval "$1"',
        'sh',
        `JSON.stringify(${script})`,
      ],
      { encoding: 'utf8' },
    ).trim(),
  );

const claimOf = (jwt) =>
  JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8')).clientSurface;

/** The VS Code authorization, as the extension and the CLI run it: init names no client kind. */
const authorizeWith = async (approverToken, clientName) => {
  const verifier = randomBytes(32).toString('base64url');
  const init = await call(null, 'POST', '/auth/vscode/authorize/init', {
    callbackUri: 'vscode://clawai.clawai-coding-agent/auth/callback',
    state: randomBytes(32).toString('base64url'),
    codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
    clientName,
  });
  const approval = await call(approverToken, 'POST', '/auth/vscode/authorize/approve', {
    requestId: init.data.requestId,
  });
  const code = new URL(approval.data.redirectUri).searchParams.get('code');
  const exchanged = await call(null, 'POST', '/auth/vscode/authorize/exchange', {
    code,
    codeVerifier: verifier,
  });
  if (!exchanged.data?.tokens) throw new Error(`exchange failed ${exchanged.status}`);
  return exchanged.data.tokens;
};

const presenceRows = () => {
  const raw = psql(
    'claw-pg-auth',
    `select client, to_char(last_seen_at, 'YYYY-MM-DD"T"HH24:MI:SS') from user_client_presence
     where user_id='${userId}' order by client;`,
  );
  return Object.fromEntries((raw ? raw.split('\n') : []).map((line) => line.split('|')));
};

const rowClients = () => {
  const raw = psql(
    'claw-pg-auth',
    `select case when workflow like 'runtime-v2%' then 'agent'
                 when coalesce(workflow,'') = '' and request_id <> reservation_id then 'router'
                 else 'web' end as who,
       coalesce(client_kind::text, 'null'), count(*)
     from weighted_usage_records where user_id='${userId}' and state <> 'RELEASED' group by 1, 2 order by 1, 2;`,
  );
  return (raw ? raw.split('\n') : []).map((line) => {
    const [who, client, count] = line.split('|');
    return { who, client, count: Number(count) };
  });
};

async function checkRowClients() {
  const groups = rowClients();
  const text = groups.map((group) => `${group.who}:${group.client}x${group.count}`).join(' ');
  const agent = groups.filter((group) => group.who === 'agent');
  const web = groups.filter((group) => group.who === 'web');
  check(
    'usage rows: every agent call names the command line',
    agent.length === 1 && agent[0].client === 'CLI' && agent[0].count >= 4,
    text,
  );
  check(
    'usage rows: every web call names the web app',
    web.length === 1 && web[0].client === 'WEB',
    text,
  );
}

async function checkAuditAndMemory() {
  const [agentCalls, agentTokens] = psql(
    'claw-pg-auth',
    `select count(*), coalesce(sum(raw_input_tokens + raw_cached_tokens + raw_cache_write_tokens
       + raw_output_tokens + raw_reasoning_tokens), 0)
     from weighted_usage_records where user_id='${userId}' and workflow like 'runtime-v2%' and state <> 'RELEASED';`,
  )
    .split('|')
    .map(Number);
  const readLedger = () =>
    mongo(
      `db.usage_ledger.find({userId:'${userId}', action:'message.completed'}, {_id:0, context:1, quantity:1, metadata:1}).toArray()`,
    );
  const entries =
    (await poll(async () => {
      const found = readLedger();
      return found.filter((entry) => entry.context === 'CODING_AGENT').length >= agentCalls
        ? found
        : undefined;
    })) ?? readLedger();
  const agentEntries = entries.filter((entry) => entry.context === 'CODING_AGENT');
  const chatEntries = entries.filter((entry) => entry.context === 'CHAT');
  const auditTokens = agentEntries.reduce((sum, entry) => sum + entry.quantity, 0);
  check(
    'audit usage: one entry per paid agent call, with the same tokens, once',
    agentEntries.length === agentCalls && auditTokens === agentTokens,
    `entries=${agentEntries.length}/${agentCalls} tokens=${auditTokens}/${agentTokens}`,
  );
  check(
    'audit usage: agent entries name the command line and carry no text',
    agentEntries.every(
      (entry) =>
        entry.metadata?.client === 'CLI' &&
        !Object.keys(entry.metadata).some((key) =>
          ['content', 'userContent', 'prompt'].includes(key),
        ),
    ),
    [...new Set(agentEntries.map((entry) => entry.metadata?.client))].join(','),
  );
  check(
    'audit usage: the one web answer is counted once and names the web app',
    chatEntries.length === 1 && chatEntries[0].metadata?.client === 'WEB',
    `chat entries=${chatEntries.length} client=${chatEntries[0]?.metadata?.client}`,
  );

  const logins =
    (await poll(async () => {
      const found = mongo(
        `db.audit_logs.find({userId:'${userId}', action:{$in:['LOGIN','LOGOUT']}}, {_id:0, action:1, details:1, ipAddress:1}).toArray()`,
      );
      return found.some((entry) => entry.action === 'LOGOUT' && entry.details?.client === 'CLI')
        ? found
        : undefined;
    })) ?? [];
  const cliLogins = logins.filter((e) => e.action === 'LOGIN' && e.details?.client === 'CLI');
  const cliLogouts = logins.filter((e) => e.action === 'LOGOUT' && e.details?.client === 'CLI');
  check(
    'audit logins: each CLI run records its password login, its exchange and the logout as CLI',
    cliLogins.length >= 2 && cliLogins.length === cliLogouts.length * 2,
    `CLI logins=${cliLogins.length} CLI logouts=${cliLogouts.length}`,
  );
  check(
    'audit logins: the address is recorded',
    cliLogins.every((entry) => typeof entry.ipAddress === 'string' && entry.ipAddress !== ''),
    `with address ${cliLogins.filter((entry) => entry.ipAddress).length}/${cliLogins.length}`,
  );

  const learned = psql(
    'claw-pg-memory',
    `select (select count(*) from memory_records where user_id='${userId}')
       + (select count(*) from memory_suggestions where user_id='${userId}');`,
  );
  check('memory learned nothing from the agent events', learned === '0', `rows=${learned}`);
}

async function checkPresence() {
  // The headless runs above had no terminal, so they sent no heartbeat; their
  // sign-ins and refreshes must not have put anyone online on the command line.
  const afterRuns = presenceRows();
  check(
    'presence: unattended CLI runs mark nobody online',
    afterRuns.CLI === undefined,
    `rows ${JSON.stringify(afterRuns)}`,
  );

  // The CLI's exact chain: password login labelled CLI, authorize without a kind, exchange, end.
  const bootstrap = await call(null, 'POST', '/auth/login', {
    email,
    password,
    clientKind: 'CLI',
    clientName: 'ClawAI headless runner',
  });
  const cli = await authorizeWith(bootstrap.data.tokens.accessToken, 'ClawAI headless runner');
  await call(bootstrap.data.tokens.accessToken, 'POST', '/auth/logout');
  const survivors = psql(
    'claw-pg-auth',
    `select client_kind from sessions where user_id='${userId}' order by created_at desc limit 2;`,
  ).split('\n');
  check(
    'CLI sign-in chain: the surviving session is a CLI session, claim included',
    claimOf(cli.accessToken) === 'CLI' && survivors.every((kind) => kind === 'CLI'),
    `claim=${claimOf(cli.accessToken)} newest sessions=${survivors.join(',')}`,
  );
  const extension = await authorizeWith(token, 'ClawAI for VS Code');
  check(
    'extension sign-in: a web approval makes a VS Code session, never a web one',
    claimOf(extension.accessToken) === 'VSCODE' && claimOf(token) === 'WEB',
    `approver=${claimOf(token)} session=${claimOf(extension.accessToken)}`,
  );

  const adminView = async () => (await call(admin, 'GET', `/users/${userId}`)).data;
  for (const [client, bearer] of [
    ['CLI', cli.accessToken],
    ['VSCODE', extension.accessToken],
    ['WEB', token],
  ]) {
    redis('DEL', `auth:presence-touch:${userId}:${client}`);
    const beat = await call(bearer, 'POST', '/users/me/heartbeat');
    const view = await adminView();
    check(
      `presence: a ${client} heartbeat shows the user online on ${client} in the admin API`,
      beat.status === 204 && view.onlineClients?.includes(client) && view.presence === 'ONLINE',
      `heartbeat ${beat.status}, online on ${(view.onlineClients ?? []).join(',')}`,
    );
    const listed = await call(
      admin,
      'GET',
      `/users?client=${client}&search=${encodeURIComponent(email)}`,
    );
    check(
      `presence: the admin users list filter finds the user online on ${client}`,
      listed.data?.data?.some((entry) => entry.id === userId) ||
        (Array.isArray(listed.data) && listed.data.some((entry) => entry.id === userId)),
      `status ${listed.status}`,
    );
  }
  const unseen = await call(
    admin,
    'GET',
    `/users?client=UNKNOWN&search=${encodeURIComponent(email)}`,
  );
  const unseenRows = unseen.data?.data ?? unseen.data ?? [];
  check(
    'presence: the filter leaves out an app the user is not on',
    Array.isArray(unseenRows) && !unseenRows.some((entry) => entry.id === userId),
    `status ${unseen.status}`,
  );
  const summary = (await call(admin, 'GET', '/users/presence-summary')).data;
  check(
    'presence: the summary counts users online per app',
    ['WEB', 'VSCODE', 'CLI'].every((client) => summary.onlineByClient?.[client] >= 1),
    JSON.stringify(summary.onlineByClient),
  );

  // Age the two pairs, then refresh each session: only the extension's moves.
  psql(
    'claw-pg-auth',
    `update user_client_presence set last_seen_at = (now() at time zone 'utc') - interval '30 minutes'
     where user_id='${userId}' and client in ('CLI','VSCODE');`,
  );
  const aged = presenceRows();
  for (const client of ['CLI', 'VSCODE']) redis('DEL', `auth:presence-touch:${userId}:${client}`);
  const cliRefresh = await call(null, 'POST', '/auth/refresh', { refreshToken: cli.refreshToken });
  const editorRefresh = await call(null, 'POST', '/auth/refresh', {
    refreshToken: extension.refreshToken,
  });
  const refreshed = presenceRows();
  check(
    'presence: a CLI token refresh does not mark the user online',
    cliRefresh.status === 200 && refreshed.CLI === aged.CLI,
    `status ${cliRefresh.status}, CLI ${aged.CLI} -> ${refreshed.CLI}`,
  );
  check(
    'presence: an extension token refresh still does, as before',
    editorRefresh.status === 200 && refreshed.VSCODE > aged.VSCODE,
    `status ${editorRefresh.status}, VSCODE ${aged.VSCODE} -> ${refreshed.VSCODE}`,
  );
  const [latest, newest] = psql(
    'claw-pg-auth',
    `select (select last_seen_at from users where id='${userId}'),
       (select max(last_seen_at) from user_client_presence where user_id='${userId}');`,
  ).split('|');
  check(
    'presence: the account last seen is the latest of its apps',
    latest >= newest,
    `users=${latest} newest pair=${newest}`,
  );

  const badKind = await call(null, 'POST', '/auth/login', {
    email,
    password,
    clientKind: 'UNKNOWN',
  });
  check(
    'abuse: UNKNOWN is not a client a login can claim',
    badKind.status === 400,
    `status ${badKind.status}`,
  );
  const anonymousBeat = await call(null, 'POST', '/users/me/heartbeat');
  check(
    'abuse: a heartbeat with no token is refused',
    anonymousBeat.status === 401,
    `status ${anonymousBeat.status}`,
  );
}

async function checkAdminViews() {
  const sum = (lines) => lines.reduce((total, line) => total + line.requests, 0);
  const names = (lines) => (lines ?? []).map((line) => `${line.client}x${line.requests}`).join(' ');
  const allTokens = usageRows().reduce((total, row) => total + row.tokens, 0);

  const breakdown = (await call(admin, 'GET', `/admin/users/${userId}/usage-breakdown?hours=24`))
    .data;
  check(
    'admin user usage dialog: split by app adds up to the total and shows the coding agent',
    sum(breakdown.clients ?? []) === breakdown.totals.requests &&
      breakdown.clients.some((line) => line.client === 'CLI') &&
      breakdown.clients.some((line) => line.client === 'WEB'),
    `${names(breakdown.clients)} total=${breakdown.totals.requests}`,
  );
  const observed = (
    await call(admin, 'GET', `/admin/observability/clients?days=1&userId=${userId}`)
  ).data;
  check(
    'admin observability: usage by app under the shared filters',
    sum(observed.clients ?? []) === breakdown.totals.requests,
    names(observed.clients),
  );
  const consumption = (await call(admin, 'GET', `/admin/usage-explorer/users/${userId}?days=1`))
    .data;
  check(
    'usage explorer: split by app, and input plus output equals the metered tokens',
    sum(consumption.clients ?? []) === consumption.totals.requests &&
      consumption.totals.inputTokens + consumption.totals.outputTokens === allTokens,
    `${names(consumption.clients)} input+output=${consumption.totals.inputTokens + consumption.totals.outputTokens} rows=${allTokens}`,
  );
  const overview = (
    await call(admin, 'GET', `/admin/observability/overview?days=1&userId=${userId}`)
  ).data;
  const metrics = overview.totals?.metrics;
  check(
    'observability pages: input plus output equals the metered tokens',
    metrics?.inputTokens + metrics?.outputTokens === allTokens,
    `input+output=${metrics?.inputTokens + metrics?.outputTokens} rows=${allTokens}`,
  );
  const mine = (await call(token, 'GET', '/auth/me/usage/breakdown')).data;
  check(
    "the user's own usage splits by app",
    (mine.byClient ?? []).some((line) => line.client === 'CLI') &&
      mine.byClient.some((line) => line.client === 'WEB'),
    names(mine.byClient),
  );
}

async function checkMetrics() {
  const text = execFileSync(
    'docker',
    [
      'exec',
      '-e',
      'NODE_EXTRA_CA_CERTS=/certs/rootCA.pem',
      'claw-auth-service',
      'node',
      '-e',
      "fetch('https://auth-service:4001/api/v1/metrics').then(async (r) => process.stdout.write(await r.text()))",
    ],
    { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } },
  );
  const sample = (name, client) =>
    Number(new RegExp(`^${name}\\{client="${client}"\\} (\\d+)`, 'mu').exec(text)?.[1] ?? -1);
  check(
    'metrics: users online and model requests by app, inside the network',
    sample('claw_auth_online_users', 'vscode') >= 1 &&
      sample('claw_auth_online_users', 'web') >= 1 &&
      sample('claw_auth_model_requests_total', 'cli') >= 4,
    `online vscode=${sample('claw_auth_online_users', 'vscode')} web=${sample('claw_auth_online_users', 'web')} cli=${sample('claw_auth_online_users', 'cli')}; requests cli=${sample('claw_auth_model_requests_total', 'cli')} web=${sample('claw_auth_model_requests_total', 'web')}`,
  );
  check(
    'metrics: no user label',
    !/\{[^}]*(user|email|session)[^}]*\}/iu.test(text),
    'labels are client only',
  );
  const edge = await fetch(`${BASE}/metrics`, { signal: AbortSignal.timeout(60_000) });
  const body = await edge.text();
  check(
    'metrics: the edge does not serve them',
    !body.includes('claw_auth_'),
    `status ${edge.status}`,
  );
}

// ── the checks ──────────────────────────────────────────────────────────────

try {
  const plan = (await entitlements()).plan;
  console.log(
    `plan ${plan?.slug} day=${plan?.limits.dailyTokens} week=${plan?.limits.weeklyTokens} month=${plan?.limits.monthlyTokens} messages=${plan?.limits.messagesPerDay}`,
  );

  // 1. One web send.
  let before = await snapshot();
  const web = await webSend();
  check('web send is accepted', web.status < 300, `status ${web.status} ${web.data?.code ?? ''}`);
  let after = await settled(before);
  await poll(() => answerTokens() > before.answerTokens);
  after = { ...after, answerTokens: answerTokens() };
  exactMeter('web send', before, after);

  // 2. One headless agent run on a named model.
  before = after;
  const pinned = await agentRun();
  after = await settled(before);
  const pinnedRun = newestRun();
  check(
    'agent run (named model) completes',
    pinned.exit === 0 && pinnedRun.terminal?.type === 'run.completed',
    `exit ${pinned.exit}, ${describeTerminal(pinnedRun)}${pinned.exit === 0 ? '' : ` ${pinned.output.slice(0, 300)}`}`,
  );
  exactMeter('agent run (named model)', before, after);

  // 3. AUTO on a cost-class plan (the extension default).
  before = after;
  const auto = await agentRun('AUTO', 'AUTO');
  after = await settled(before);
  const autoRun = newestRun();
  const autoPick = psql(
    'claw-pg-chat',
    `select coalesce(m.provider,'?') || '/' || coalesce(m.model,'?') from chat_messages m
     join chat_threads t on t.id = m.thread_id where t.user_id='${userId}' and m.role='ASSISTANT'
     order by m.created_at desc limit 1;`,
  );
  check(
    'agent run (AUTO) is admitted and completes on a cost-class plan',
    auto.exit === 0 && autoRun.terminal?.type === 'run.completed',
    `exit ${auto.exit}, ${describeTerminal(autoRun)}, routed ${autoPick}${auto.exit === 0 ? '' : ` ${auto.output.slice(0, 300)}`}`,
  );
  exactMeter('agent run (AUTO)', before, after);

  // 3b. A run with a tool: the first turn and the continuation are two paid calls, each gated,
  // each with its own credit request id and its own usage row. The day counter (this user's own)
  // starts from zero so two large prompts fit the Free day.
  {
    writeFileSync(join(workspace, 'note.txt'), 'PONG');
    redis('SET', counterKey('day'), '0', 'KEEPTTL');
    before = await snapshot();
    const tooled = await agentRun('GEMINI', MODEL, READ_A_FILE, '4');
    after = await settled(before);
    const toolRun = newestRun();
    check(
      'agent run (with a tool) completes',
      toolRun.terminal?.type === 'run.completed',
      `exit ${tooled.exit}, ${describeTerminal(toolRun)}${tooled.exit === 0 ? '' : ` ${tooled.output.slice(0, 300)}`}`,
    );
    check(
      'agent run (with a tool) makes more than one paid call',
      after.ledger.requests - before.ledger.requests >= 2,
      `calls=${after.ledger.requests - before.ledger.requests}`,
    );
    exactMeter('agent run (with a tool)', before, after);
  }
  const [agentRows, agentRequestIds] = psql(
    'claw-pg-auth',
    `select count(*), count(distinct request_id) from weighted_usage_records
     where user_id='${userId}' and workflow like 'runtime-v2%';`,
  ).split('|');
  check(
    'every paid agent call had its own credit request id',
    Number(agentRows) >= 4 && agentRows === agentRequestIds,
    `rows=${agentRows} distinct request ids=${agentRequestIds}`,
  );

  // 4. A used-up window refuses both clients with the same code.
  for (const [window, code] of [
    ['day', 'QUOTA_DAILY_EXCEEDED'],
    ['week', 'QUOTA_WEEKLY_EXCEEDED'],
    ['month', 'QUOTA_MONTHLY_EXCEEDED'],
  ]) {
    const key = counterKey(window);
    if (!key) {
      check(`${window} counter exists`, false, 'no redis key');
      continue;
    }
    const original = redis('GET', key);
    redis('SET', key, USED_UP, 'KEEPTTL');
    try {
      const start = await snapshot();
      const refusedWeb = await webSend();
      check(
        `${window} used up: web send is refused`,
        refusedWeb.status === 429 && refusedWeb.data?.code === code,
        `status ${refusedWeb.status} ${refusedWeb.data?.code ?? ''}`,
      );
      const route = await startRoute();
      check(
        `${window} used up: agent start is refused with the web code`,
        route.status === 429 && route.data?.code === code,
        `status ${route.status} ${route.data?.code ?? ''}`,
      );
      const runBefore = newestRun().runId;
      const refused = await agentRun();
      await wait(SETTLE_MS);
      const latest = newestRun();
      check(
        `${window} used up: headless agent run does not run`,
        refused.exit !== 0 && latest.runId === runBefore,
        `exit ${refused.exit}; headless output names ${code}: ${refused.output.includes(code)}`,
      );
      const end = await snapshot();
      unchanged(`${window} used up`, start, end);
      check(
        `${window} used up: no daily message is counted`,
        end.messages === start.messages,
        `messages +${end.messages - start.messages}`,
      );
    } finally {
      redis('SET', key, original || '0', 'KEEPTTL');
    }
  }

  // 5. A refusal mid-run: admission passes (something is left), the first model call cannot afford
  // its prompt, and the run ends as run.failed with the web code.
  {
    const key = counterKey('day');
    const original = redis('GET', key);
    const limit = (await entitlements()).quota.dailyLimit;
    redis('SET', key, String(limit - 150), 'KEEPTTL');
    try {
      const start = await snapshot();
      const refused = await agentRun();
      await wait(SETTLE_MS);
      const run = newestRun();
      check(
        'refusal mid-run: ends run.failed with QUOTA_DAILY_EXCEEDED',
        run.terminal?.type === 'run.failed' &&
          run.terminal.payload?.reason?.code === 'QUOTA_DAILY_EXCEEDED',
        `exit ${refused.exit}, ${describeTerminal(run)}`,
      );
      unchanged('refusal mid-run', start, await snapshot());
    } finally {
      redis('SET', key, original || '0', 'KEEPTTL');
    }
  }

  // 6. The daily message limit refuses both. Only this user's own counter is changed, then restored.
  {
    const limit = (await entitlements()).plan.limits.messagesPerDay;
    const original = countedMessages();
    if (typeof limit !== 'number' || original < 1) {
      check('message limit is testable', false, `plan limit ${limit}, counted ${original}`);
    } else {
      await thread('start route');
      setCountedMessages(limit);
      try {
        const start = await snapshot();
        const refusedWeb = await webSend();
        check(
          'message limit: web send is refused',
          refusedWeb.status === 429 &&
            refusedWeb.data?.code === 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
          `status ${refusedWeb.status} ${refusedWeb.data?.code ?? ''} at ${start.counted}/${limit}`,
        );
        const route = await startRoute();
        check(
          'message limit: agent start is refused with the web code',
          route.status === 429 && route.data?.code === 'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
          `status ${route.status} ${route.data?.code ?? ''}`,
        );
        const refused = await agentRun();
        await wait(SETTLE_MS);
        const end = await snapshot();
        check(
          'message limit: headless agent run does not run',
          refused.exit !== 0 && end.messages === start.messages && end.counted === limit,
          `exit ${refused.exit}, stored +${end.messages - start.messages}, counter ${end.counted}/${limit}, names the code: ${refused.output.includes('PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED')}`,
        );
        unchanged('message limit', start, end);
      } finally {
        setCountedMessages(original);
      }
    }
  }

  // 7. Abuse, through the same edge a client uses. Nothing here may call a model.
  {
    const start = await snapshot();
    const spoofed = await startRoute('GEMINI', 'qa-unpriced-model', {
      headers: { 'x-claw-runtime-plan-routing': '1' },
    });
    check(
      'abuse: a client-sent routing header does not open a model outside the plan',
      spoofed.status === 403,
      `status ${spoofed.status} ${spoofed.data?.code ?? ''}`,
    );
    const anonymous = await startRoute('AUTO', 'AUTO', { token: null });
    check(
      'abuse: a start with no token is refused',
      anonymous.status === 401,
      `status ${anonymous.status}`,
    );
    const foreign = await call(admin, 'POST', '/chat-threads', {
      title: 'shared meter foreign thread',
      useMemory: false,
    });
    try {
      const crossed = await startRoute('AUTO', 'AUTO', { threadId: foreign.data.id });
      check(
        "abuse: a start on another user's thread is refused",
        crossed.status === 404,
        `status ${crossed.status} ${crossed.data?.code ?? ''}`,
      );
    } finally {
      await call(admin, 'DELETE', `/chat-threads/${foreign.data.id}`);
    }
    for (const path of ['/internal/runtime/admissions', '/internal/quota/finalize']) {
      const edge = await call(token, 'POST', path, { userId });
      check(`abuse: the edge does not route ${path}`, edge.status === 404, `status ${edge.status}`);
    }
    unchanged('abuse', start, await snapshot());
  }

  // ── M2: one client dimension, presence, observability ──────────────────
  await checkRowClients();
  await checkAuditAndMemory();
  await checkPresence();
  await checkAdminViews();
  await checkMetrics();

  const rows = usageRows();
  const spent = rows.reduce((sum, row) => sum + row.costMicroUsd, 0);
  console.log(
    `cost of this run (settled provider cost, router calls included): $${(spent / 1_000_000).toFixed(6)} over ${rows.length} rows`,
  );
} finally {
  // Counters changed above are restored in their own blocks. chat-service does not remove a deleted
  // account's chats, so the threads go first, through the user's own delete.
  token = await login();
  for (const id of threads.values()) await call(token, 'DELETE', `/chat-threads/${id}`);
  const threadsLeft = await poll(async () => {
    const left = psql(
      'claw-pg-chat',
      `select count(*) from chat_threads where user_id='${userId}';`,
    );
    return left === '0' ? 'none' : undefined;
  });
  check(
    'cleanup: the throw-away user keeps no chat',
    threadsLeft === 'none',
    `threads ${threads.size}`,
  );
  const removed = await call(token, 'DELETE', '/users/me', { currentPassword: password });
  const gone =
    Number(psql('claw-pg-auth', `select count(*) from users where id='${userId}';`)) === 0;
  check('cleanup: the throw-away user is deleted', gone, `status ${removed.status}`);
  const presenceLeft = psql(
    'claw-pg-auth',
    `select count(*) from user_client_presence where user_id='${userId}';`,
  );
  check('cleanup: presence goes with the account', presenceLeft === '0', `rows=${presenceLeft}`);
  const keys = quotaKeys();
  for (const key of keys) redis('DEL', key);
  console.log(`cleanup: quota counters deleted=${keys.length}`);
  rmSync(scratch, { recursive: true, force: true });
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
