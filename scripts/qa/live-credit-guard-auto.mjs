#!/usr/bin/env node
// ADR-161 amendment (2026-12-12) live proof of the AUTO credit guard, through the real stack:
// an AUTO turn that would spend PURCHASED credit is refused under STOP before any hold is taken,
// goes ahead under ASK / FALLBACK when no included model is on the chain (credit spent last), and
// goes ahead under every setting while the plan allowance still covers the turn. A new account
// starts on ASK. The reservation rows in the local auth DB show whether a paid model was dialled.
//
// Local dev stack only. Creates throw-away users (random passwords, never printed) and bans them.
//   NODE_TLS_REJECT_UNAUTHORIZED=0 node --env-file=.env scripts/qa/live-credit-guard-auto.mjs
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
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
const login = async (email, password) =>
  (await call(null, 'POST', '/auth/login', { email, password })).data.tokens.accessToken;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sql = (statement) =>
  execFileSync('docker', [
    'exec',
    'claw-pg-auth',
    'sh',
    '-c',
    `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "${statement}"`,
  ])
    .toString()
    .trim();

async function newestAssistant(token, threadId, ignoreId = null) {
  for (let i = 0; i < 45; i += 1) {
    await sleep(2000);
    const page = await call(token, 'GET', `/chat-messages/thread/${threadId}?limit=5`);
    const top = (page.data?.data ?? [])[0];
    if (
      top?.role === 'ASSISTANT' &&
      top.id !== ignoreId &&
      top.status !== 'STREAMING' &&
      top.status !== 'PENDING'
    ) {
      return top;
    }
  }
  return null;
}

// A Free plan opens 5 chats a day: the phases share two threads instead of opening one per turn.
async function autoTurn(token, userId, mode, shared = {}) {
  const pref = await call(token, 'PATCH', '/users/me/preferences', { creditFallbackMode: mode });
  check(`mode set to ${mode}`, pref.status === 200, `got ${pref.status}`);
  const before = Number(
    sql(
      `select count(*) from credit_ledger_entries where user_id='${userId}' and kind='RESERVATION'`,
    ),
  );
  if (!shared.threadId) {
    const thread = await call(token, 'POST', '/chat-threads', {
      title: `qa guard ${mode}`,
      routingMode: 'AUTO',
    });
    shared.threadId = thread.data?.id;
  }
  await call(token, 'POST', '/chat-messages', {
    threadId: shared.threadId,
    content: 'Say hello in five words.',
    routingMode: 'AUTO',
  });
  const answer = await newestAssistant(token, shared.threadId, shared.lastAnswerId ?? null);
  shared.lastAnswerId = answer?.id ?? shared.lastAnswerId;
  const holds =
    Number(
      sql(
        `select count(*) from credit_ledger_entries where user_id='${userId}' and kind='RESERVATION'`,
      ),
    ) - before;
  const meta = answer?.metadata ?? {};
  const code = String(meta.errorCode ?? answer?.errorCode ?? '');
  console.log(
    `  ${mode}: provider=${answer?.provider} status=${answer?.status} errorCode=${code} holds=${holds} creditFallback=${JSON.stringify(meta.creditFallback ?? null)}`,
  );
  return { answer, meta, code, holds };
}

const admin = await login(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
const suffix = randomBytes(4).toString('hex');
const email = `qa-guard-${suffix}@claw.local`;
const password = `Qa-${randomBytes(12).toString('base64url')}9a!`;
const created = await call(admin, 'POST', '/users', {
  email,
  username: `qa_guard_${suffix}`,
  password,
});
const userId = created.data?.id;
try {
  const nextPassword = `Qa-${randomBytes(12).toString('base64url')}9a!`;
  const changed = await call(await login(email, password), 'PATCH', '/users/me/password', {
    currentPassword: password,
    newPassword: nextPassword,
  });
  if (changed.status >= 300) throw new Error(`password change failed ${changed.status}`);
  const token = await login(email, nextPassword);

  const me = await call(token, 'GET', '/auth/me');
  check(
    'a new account starts on ASK',
    (me.data?.user ?? me.data)?.creditFallbackMode === 'ASK',
    String((me.data?.user ?? me.data)?.creditFallbackMode),
  );

  // $1 of purchased credit and an empty plan allowance: a paid AUTO pick would reach the credit.
  const adjust = await call(admin, 'POST', `/admin/credit/wallets/${userId}/adjust`, {
    amountMicroUsd: 1_000_000,
    reason: 'qa credit guard live proof',
  });
  check('wallet funded with purchased credit', adjust.status === 201, `got ${adjust.status}`);
  sql(`update user_credit_wallets set grant_micro_usd = 0 where user_id='${userId}'`);

  const stop = await autoTurn(token, userId, 'STOP');
  check(
    'STOP: the turn is refused with the credit message (402)',
    /PAYG_CREDIT_EXHAUSTED/u.test(stop.code),
    stop.code,
  );
  check(
    'STOP: no hold was taken, so no paid model was dialled',
    stop.holds === 0,
    `holds ${stop.holds}`,
  );

  const emptyAllowance = {};
  for (const mode of ['ASK', 'FALLBACK']) {
    const turn = await autoTurn(token, userId, mode, emptyAllowance);
    check(
      `${mode}: no included model on the chain, so the paid model is dialled last (a hold is taken)`,
      turn.holds >= 1,
      `holds ${turn.holds}`,
    );
  }

  // The plan allowance covers the turn: every setting lets the paid model run, allowance first.
  sql(`update user_credit_wallets set grant_micro_usd = 5000000 where user_id='${userId}'`);
  const coveredAllowance = {};
  for (const mode of ['STOP', 'ASK', 'FALLBACK']) {
    const turn = await autoTurn(token, userId, mode, coveredAllowance);
    check(
      `${mode}: the allowance covers the turn, so the paid model is dialled`,
      turn.holds >= 1 && !/PAYG_CREDIT_EXHAUSTED/u.test(turn.code),
      `holds ${turn.holds} code ${turn.code}`,
    );
  }
} finally {
  if (userId) {
    await call(admin, 'POST', `/users/${userId}/ban`, { reason: 'QA account, credit guard proof' });
  }
}
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
