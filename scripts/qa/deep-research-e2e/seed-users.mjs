#!/usr/bin/env node
// Makes the local test users through the real admin API, then sets the few states the API cannot (account age,
// unverified email) with SQL on the LOCAL auth database only. Every account is `dre2e-*@dr-e2e.local`.
//   node seed-users.mjs            create or refresh (passwords are made fresh and written to tmp/dr-e2e/users.json)
//   node seed-users.mjs --only=starter-zero,new   refresh just those
//   node seed-users.mjs --cleanup  delete every dre2e-* user from the local auth database
// The password file is git-ignored (tmp/). Nothing is printed except user names, plans and states.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adminToken, call, login } from './lib/api.mjs';
import { env } from './lib/util.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const USERS_FILE = resolve(HERE, '../../../tmp/dr-e2e/users.json');
const AUTH_DB = {
  container: env('DR_E2E_AUTH_DB_CONTAINER', 'claw-pg-auth'),
  user: 'claw',
  db: 'claw_auth',
};
const DOMAIN = 'dr-e2e.local';
const ONE_DOLLAR = 1_000_000;

/** The test population. `state` flags are applied after the account exists. */
export const USER_SPECS = [
  {
    key: 'free',
    plan: 'free',
    note: 'default sign-up plan, account aged 3 days, email verified',
    aged: true,
  },
  {
    key: 'trial',
    plan: 'free',
    note: 'default sign-up plan on its trial, aged 3 days',
    aged: true,
  },
  { key: 'starter', plan: 'starter', aged: true },
  { key: 'plus', plan: 'plus', aged: true },
  { key: 'pro', plan: 'pro', aged: true },
  { key: 'team', plan: 'team', aged: true },
  { key: 'scale', plan: 'scale', aged: true },
  { key: 'unlimited', plan: 'unlimited', aged: true },
  {
    key: 'free-credit',
    plan: 'free',
    creditMicroUsd: 5 * ONE_DOLLAR,
    aged: true,
    note: 'Free with 5 dollars of credit',
  },
  {
    key: 'pro-credit',
    plan: 'pro',
    creditMicroUsd: 5 * ONE_DOLLAR,
    aged: true,
    note: 'Pro with 5 dollars of credit',
  },
  {
    key: 'pro-low-credit',
    plan: 'pro',
    creditMicroUsd: Math.round(0.5 * ONE_DOLLAR),
    aged: true,
    note: 'Pro with 50 cents: less than one job',
  },
  {
    key: 'starter-zero',
    plan: 'starter',
    creditMicroUsd: 0,
    aged: true,
    note: 'Starter, credit exactly zero',
  },
  {
    key: 'starter-credit',
    plan: 'starter',
    creditMicroUsd: 3 * ONE_DOLLAR,
    aged: true,
    note: 'Starter with 3 dollars of credit',
  },
  { key: 'unverified', plan: 'free', aged: true, unverified: true, note: 'email not verified' },
  { key: 'new', plan: 'free', aged: false, note: 'verified, created just now (under 24 hours)' },
  {
    key: 'other-pro',
    plan: 'pro',
    aged: true,
    note: 'a second Pro user, for cross-user (IDOR) checks',
  },
  { key: 'admin', plan: 'unlimited', aged: true, role: 'ADMIN', note: 'a second administrator' },
];

const emailOf = (key) => `dre2e-${key}@${DOMAIN}`;
const usernameOf = (key) => `dre2e_${key.replaceAll('-', '_')}`;

function sql(text) {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      AUTH_DB.container,
      'psql',
      '-U',
      AUTH_DB.user,
      '-d',
      AUTH_DB.db,
      '-v',
      'ON_ERROR_STOP=1',
      '-q',
      '-t',
      '-A',
      '-f',
      '-',
    ],
    { input: text, encoding: 'utf8' },
  ).trim();
}

function newPassword() {
  return `Dr-${randomBytes(9).toString('base64url')}-9a!`;
}

async function planIds(token) {
  const res = await call('GET', '/admin/plans', { token });
  if (res.status !== 200) throw new Error(`cannot list plans: HTTP ${res.status}`);
  return new Map(res.json.map((plan) => [plan.slug, plan.id]));
}

async function findUser(token, email) {
  const res = await call('GET', `/users?search=${encodeURIComponent(email)}&limit=5`, { token });
  return res.json?.data?.find((user) => user.email === email) ?? null;
}

export function loadUsers() {
  if (!existsSync(USERS_FILE))
    throw new Error('tmp/dr-e2e/users.json is missing: run seed-users.mjs first');
  return JSON.parse(readFileSync(USERS_FILE, 'utf8'));
}

async function cleanup() {
  const out = sql(`delete from users where email like 'dre2e-%@${DOMAIN}' returning email;`);
  console.log(`removed ${out === '' ? 0 : out.split('\n').length} dre2e users from ${AUTH_DB.db}`);
  if (existsSync(USERS_FILE)) writeFileSync(USERS_FILE, '{}\n');
}

async function seed(only) {
  const admin = await adminToken();
  const plans = await planIds(admin);
  const previous = existsSync(USERS_FILE) ? JSON.parse(readFileSync(USERS_FILE, 'utf8')) : {};
  const result = {};
  for (const spec of USER_SPECS.filter((s) => only === null || only.includes(s.key))) {
    const email = emailOf(spec.key);
    const password = newPassword();
    let user = await findUser(admin, email);
    if (user === null) {
      const created = await call('POST', '/users', {
        token: admin,
        body: {
          email,
          username: usernameOf(spec.key),
          password,
          firstName: 'DR',
          lastName: spec.key.slice(0, 40),
          role: spec.role ?? 'USER',
        },
      });
      if (created.status !== 201)
        throw new Error(
          `cannot create ${email}: HTTP ${created.status} ${created.text.slice(0, 200)}`,
        );
      user = created.json;
    } else {
      // Reuse the account: set a fresh password the same way a person would (admin sets, user changes).
      const reset = await call('POST', `/users/${user.id}/password`, {
        token: admin,
        body: { mode: 'MANUAL', password },
      });
      if (reset.status !== 200) throw new Error(`cannot reset ${email}: HTTP ${reset.status}`);
    }
    // The account must change the first password; do it as the user would, to the final one.
    const first = await login(email, password);
    const finalPassword = newPassword();
    const changed = await call('PATCH', '/users/me/password', {
      token: first.token,
      body: { currentPassword: password, newPassword: finalPassword },
    });
    if (changed.status !== 204)
      throw new Error(`cannot set the final password of ${email}: HTTP ${changed.status}`);
    if (spec.plan !== 'free' || spec.key === 'free-credit') {
      const planId = plans.get(spec.plan);
      if (planId === undefined) throw new Error(`no plan with slug ${spec.plan} on this stack`);
      const assigned = await call('POST', `/admin/plans/users/${user.id}/assign`, {
        token: admin,
        body: { planId, durationMonths: 12, grantReason: 'Deep research local end-to-end test' },
      });
      if (assigned.status >= 300)
        throw new Error(
          `cannot assign ${spec.plan} to ${email}: HTTP ${assigned.status} ${assigned.text.slice(0, 200)}`,
        );
    }
    if (spec.creditMicroUsd !== undefined) {
      const wallet = await call('GET', `/admin/credit/wallets/${user.id}`, { token: admin });
      const have = Number(wallet.json?.availableMicroUsd ?? wallet.json?.balanceMicroUsd ?? 0);
      const delta = spec.creditMicroUsd - (Number.isFinite(have) ? have : 0);
      if (delta !== 0) {
        const adjusted = await call('POST', `/admin/credit/wallets/${user.id}/adjust`, {
          token: admin,
          body: { amountMicroUsd: delta, reason: 'Deep research local end-to-end test credit' },
        });
        if (adjusted.status >= 300)
          throw new Error(
            `cannot set credit of ${email}: HTTP ${adjusted.status} ${adjusted.text.slice(0, 200)}`,
          );
      }
    }
    result[spec.key] = {
      email,
      password: finalPassword,
      id: user.id,
      plan: spec.plan,
      role: spec.role ?? 'USER',
    };
    console.log(`${spec.key.padEnd(16)} ${spec.plan.padEnd(10)} ${spec.note ?? ''}`);
  }
  // States the API does not offer: account age and email verification.
  const aged = USER_SPECS.filter((s) => s.aged)
    .map((s) => `'${emailOf(s.key)}'`)
    .join(',');
  const fresh = USER_SPECS.filter((s) => !s.aged)
    .map((s) => `'${emailOf(s.key)}'`)
    .join(',');
  const unverified = USER_SPECS.filter((s) => s.unverified)
    .map((s) => `'${emailOf(s.key)}'`)
    .join(',');
  sql(`update users set created_at = now() - interval '3 days' where email in (${aged});
       ${fresh === '' ? '' : `update users set created_at = now() where email in (${fresh});`}
       ${unverified === '' ? '' : `update users set email_verified_at = null where email in (${unverified});`}`);
  mkdirSync(dirname(USERS_FILE), { recursive: true });
  writeFileSync(USERS_FILE, `${JSON.stringify({ ...previous, ...result }, null, 2)}\n`, {
    mode: 0o600,
  });
  console.log(`\nwrote ${Object.keys(result).length} users to tmp/dr-e2e/users.json (git-ignored)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--cleanup')) await cleanup();
  else {
    const flag = process.argv.find((arg) => arg.startsWith('--only='));
    await seed(flag === undefined ? null : flag.slice(7).split(','));
  }
}
