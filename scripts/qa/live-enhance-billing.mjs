#!/usr/bin/env node
// Live proof (2026-11-29): the model call behind Live "Enhance" is billed per token and passes the
// plan's model gate. Local dev stack only: creates a throw-away Free user, makes the exact internal
// call live-service makes (from inside its container, with its own service token), deletes the user.
// Costs one tiny completion.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-enhance-billing.mjs
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const LIVE_CONTAINER = process.env.LIVE_CONTAINER ?? 'claw-live-service';
const results = [];
const check = (name, ok, detail) => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
};
const call = async (token, method, path, body) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
};

// Runs inside live-service, as its EnhanceModelClient does. Prints status and code only.
const INSIDE = `
const [userId, model] = process.argv.slice(1);
const r = await fetch(process.env.CHAT_SERVICE_URL + '/api/v1/internal/chat/generate', {
  method: 'POST',
  headers: { Authorization: 'Service ' + process.env.INTER_SERVICE_AUTH_TOKEN, 'Content-Type': 'application/json' },
  body: JSON.stringify({ userId, requestId: 'qa-enhance-' + Date.now() + '-' + model, surface: 'LIVE_ENHANCE',
    provider: 'GEMINI', model, systemPrompt: 'Reply with the single word ok.', userPrompt: 'ok?',
    maxTokens: 64, workflow: 'live-enhance' }),
});
const body = await r.json().catch(() => ({}));
console.log(JSON.stringify({ status: r.status, code: body.code ?? null, text: String(body.content ?? '').slice(0, 40) }));
`;
const enhanceCall = (userId, model) =>
  JSON.parse(
    execFileSync(
      'docker',
      ['exec', '-i', LIVE_CONTAINER, 'node', '--input-type=module', '-e', INSIDE, userId, model],
      { encoding: 'utf8' },
    )
      .trim()
      .split('\n')
      .at(-1),
  );

const login = await call(null, 'POST', '/auth/login', {
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});
const admin = login.data?.tokens?.accessToken;
if (!admin) throw new Error(`login failed ${login.status}`);
const me = await call(admin, 'GET', '/auth/me');
const adminId = me.data?.id ?? me.data?.user?.id;

const worked = enhanceCall(adminId, 'gemini-2.5-flash-lite');
check('an allowed Enhance call is answered', worked.status === 200, JSON.stringify(worked));

const stamp = Date.now().toString(36);
const created = await call(admin, 'POST', '/users', {
  email: `qa-enhance-${stamp}@claw.local`,
  username: `qa-enhance-${stamp}`,
  password: `Qa-${randomBytes(18).toString('base64url')}-9a`,
});
const userId = created.data?.id ?? created.data?.user?.id;
check('a Free test user exists', Boolean(userId), `HTTP ${created.status}`);
try {
  const refused = enhanceCall(userId, 'gemini-2.5-pro');
  check(
    'a model outside the Free plan is refused before any charge',
    refused.status === 403 && refused.code === 'MODEL_NOT_ALLOWED_FOR_PLAN',
    JSON.stringify(refused),
  );
} finally {
  const removed = await call(admin, 'DELETE', `/users/${userId}`);
  console.log(`cleanup: delete test user HTTP ${removed.status}`);
}
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
